import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const spool = '/var/lib/photos/document-jobs';
function limitSetting(name, fallback, max) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 1
    ? Math.min(value, max)
    : fallback;
}
const previewLimit = limitSetting('DOCUMENT_PREVIEW_PAGES', 60, 100);
const scanLimit = limitSetting('DOCUMENT_OCR_PAGES', 20, 100);
const processingSeconds = limitSetting('DOCUMENT_PROCESS_SECONDS', 150, 300);
const textLimit = 128 * 1024;
const ticketName = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const officeExtensions = new Map([
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'docx',
  ],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'pptx',
  ],
  ['application/vnd.oasis.opendocument.text', 'odt'],
  ['application/vnd.oasis.opendocument.spreadsheet', 'ods'],
  ['application/vnd.oasis.opendocument.presentation', 'odp'],
]);

async function contents(file, limit) {
  const handle = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error('Invalid input');
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

async function render(job) {
  const temporary = await mkdtemp('/tmp/document-');
  try {
    const { mime } = JSON.parse(await contents(join(job, 'input.json'), 1024));
    const extension = officeExtensions.get(mime);
    const source = join(temporary, extension ? `input.${extension}` : 'input');
    await copyFile(join(job, 'source'), source, constants.COPYFILE_EXCL);
    const limit = Date.now() + processingSeconds * 1000;
    const run = async (command, args, seconds = 25) => {
      const remaining = Math.min(
        seconds,
        Math.floor((limit - Date.now()) / 1000),
      );
      if (remaining < 1) throw new Error('Processing timeout');
      const { stdout } = await execute(
        'timeout',
        ['--kill-after=2s', String(remaining), command, ...args],
        {
          cwd: temporary,
          maxBuffer: 512 * 1024,
          env: {
            PATH: '/usr/bin:/bin',
            HOME: temporary,
            TMPDIR: temporary,
            LC_ALL: 'C.UTF-8',
            OMP_THREAD_LIMIT: '1',
          },
        },
      );
      return stdout;
    };
    if (mime === 'text/plain' || mime === 'text/csv') {
      const handle = await open(source, 'r');
      try {
        const bytes = Buffer.alloc(textLimit);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        return {
          status: 'ready',
          pageCount: null,
          textStatus:
            (await handle.stat()).size > bytesRead ? 'partial' : 'complete',
          content: bytes.subarray(0, bytesRead).toString('utf8'),
        };
      } finally {
        await handle.close();
      }
    }
    if (mime === 'image/jpeg' || mime === 'image/png') {
      const content = await run('tesseract', [
        source,
        'stdout',
        '-l',
        'spa+eng',
      ]).catch(() => null);
      return {
        status: 'ready',
        pageCount: 1,
        totalPages: 1,
        textStatus:
          content === null
            ? 'unavailable'
            : content.length > textLimit
              ? 'partial'
              : 'complete',
        content: content?.slice(0, textLimit) ?? '',
      };
    }
    let pdf = source;
    if (extension) {
      const config = join(temporary, 'profile', 'user');
      await mkdir(config, { recursive: true });
      await writeFile(
        join(config, 'registrymodifications.xcu'),
        '<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>',
      );
      await run(
        'soffice',
        [
          `-env:UserInstallation=file://${join(temporary, 'profile')}`,
          '--headless',
          '--norestore',
          '--convert-to',
          'pdf',
          '--outdir',
          temporary,
          source,
        ],
        45,
      );
      pdf = join(temporary, 'input.pdf');
    } else if (mime !== 'application/pdf') throw new Error('Unsupported input');

    const info = await run('pdfinfo', [pdf]).catch((error) => {
      if (/incorrect password/i.test(error.stderr ?? '')) return '';
      throw error;
    });
    if (!info)
      return {
        status: 'ready',
        pageCount: null,
        textStatus: 'unavailable',
        content: '',
      };
    const total = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
    if (!Number.isInteger(total) || total < 1 || total > 2147483647)
      throw new Error('Unsupported page count');
    const paragraphs = [];
    let length = 0;
    let rendered = 0;
    let indexed = 0;
    const image = join(temporary, 'page.png');
    for (let page = 1; page <= total; page++) {
      if (
        Date.now() > limit - 2000 ||
        (page > previewLimit && (length >= textLimit || page > 500))
      )
        break;
      let raster = false;
      if (page <= previewLimit && rendered === page - 1) {
        try {
          await run(
            'pdftoppm',
            [
              '-f',
              String(page),
              '-l',
              String(page),
              '-scale-to',
              '1600',
              '-singlefile',
              '-png',
              pdf,
              join(temporary, 'page'),
            ],
            12,
          );
          await copyFile(image, join(job, `${page}.png`));
          rendered++;
          raster = true;
        } catch {
          /* Saved pages remain available. */
        }
      }
      if (length >= textLimit) continue;
      let text = await run('pdftotext', [
        '-f',
        String(page),
        '-l',
        String(page),
        pdf,
        '-',
      ]).catch(() => null);
      if ((text === null || !text.trim()) && page <= scanLimit && raster)
        text = await run(
          'tesseract',
          [image, 'stdout', '-l', 'spa+eng'],
          8,
        ).catch(() => null);
      else if (text !== null && !text.trim()) text = null;
      if (text === null) continue;
      indexed++;
      paragraphs.push(text);
      length += text.length + 1;
    }
    return {
      status: 'ready',
      pageCount: rendered || null,
      totalPages: total,
      textStatus:
        indexed === total && length <= textLimit
          ? 'complete'
          : indexed
            ? 'partial'
            : 'unavailable',
      content: paragraphs.join('\n').slice(0, textLimit),
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function runOnce() {
  for (const ticket of await readdir(spool, { withFileTypes: true })) {
    if (!ticket.isDirectory() || !ticketName.test(ticket.name)) continue;
    const job = join(spool, ticket.name);
    try {
      await readFile(join(job, 'result.json'), {
        flag: constants.O_RDONLY | constants.O_NOFOLLOW,
      });
      continue;
    } catch (error) {
      if (error.code !== 'ENOENT') continue;
    }
    let result;
    try {
      result = await render(job);
    } catch {
      result = { status: 'failed', pageCount: null, content: '' };
    }
    await writeFile(join(job, 'result.partial'), JSON.stringify(result), {
      mode: 0o600,
    });
    await rename(join(job, 'result.partial'), join(job, 'result.json'));
  }
}

if (process.argv[2] === 'once') await runOnce();
else
  while (true) {
    try {
      await runOnce();
    } catch {
      console.error('No se pudo leer la cola documental.');
    }
    await delay(2000);
  }

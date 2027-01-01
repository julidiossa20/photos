import type { FileHandle } from 'node:fs/promises';
import { extname } from 'node:path';
import { documentUploadExtensions } from '@photos/shared';
import { openPromise } from 'yauzl';

const office = {
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'word/document.xml',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  ],
  xlsx: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'xl/workbook.xml',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
  ],
  pptx: [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'ppt/presentation.xml',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
  ],
  odt: ['application/vnd.oasis.opendocument.text', 'content.xml', null],
  ods: ['application/vnd.oasis.opendocument.spreadsheet', 'content.xml', null],
  odp: ['application/vnd.oasis.opendocument.presentation', 'content.xml', null],
} as const;

export const documentExtensions: readonly string[] = documentUploadExtensions;

async function officeMime(
  path: string,
  format: (typeof office)[keyof typeof office],
) {
  const [mime, main, contentType] = format;
  const zip = await openPromise(path, {
    lazyEntries: true,
    autoClose: false,
    strictFileNames: true,
    validateEntrySizes: true,
  });
  try {
    if (zip.entryCount > 3000) throw new Error('Tamaño del paquete');
    let total = 0;
    let signature = '';
    const names = new Set<string>();
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      const type = (entry.externalFileAttributes >>> 16) & 0xf000;
      total += entry.uncompressedSize;
      if (
        names.has(name) ||
        (type !== 0 && type !== (name.endsWith('/') ? 0x4000 : 0x8000)) ||
        !entry.canDecodeFileData() ||
        total > 160 * 1024 ** 2 ||
        entry.uncompressedSize > 500 * Math.max(1, entry.compressedSize) ||
        /(?:^|\/)(?:vba[^/]*|macros?|basic|scripts|embeddings|activex|externallinks)(?:\/|\.|$)/i.test(
          name,
        )
      )
        throw new Error('Paquete no admitido');
      names.add(name);
      if (name !== (contentType ? '[Content_Types].xml' : 'mimetype')) continue;
      if (entry.uncompressedSize > 64 * 1024)
        throw new Error('Tipo de paquete no válido');
      const stream = await zip.openReadStreamPromise(entry);
      const buffers: Buffer[] = [];
      for await (const buffer of stream) buffers.push(buffer as Buffer);
      signature = Buffer.concat(buffers).toString('utf8');
    }
    if (
      !names.has(main) ||
      (contentType
        ? !signature.includes(contentType)
        : signature.trim() !== mime)
    )
      throw new Error('Formato interno incompatible');
    return mime;
  } finally {
    if (zip.isOpen) zip.close();
  }
}

export async function detectDocument(
  name: string,
  handle: FileHandle,
  size: number,
  path: string,
  detectImage: (handle: FileHandle, size: number) => Promise<string>,
) {
  const extension = extname(name).slice(1).toLowerCase();
  if (extension === 'pdf') {
    const head = Buffer.alloc(8);
    await handle.read(head, 0, head.length, 0);
    const tail = Buffer.alloc(Math.min(size, 4096));
    await handle.read(tail, 0, tail.length, size - tail.length);
    if (
      !/^%PDF-[12]\.\d/.test(head.toString('latin1')) ||
      !/%%EOF\s*$/.test(tail.toString('latin1'))
    )
      throw new Error('PDF incompleto');
    return 'application/pdf';
  }
  if (['jpg', 'jpeg', 'png'].includes(extension)) {
    const mime = await detectImage(handle, size);
    if (mime !== (extension === 'png' ? 'image/png' : 'image/jpeg'))
      throw new Error('Imagen incompatible');
    return mime;
  }
  if (extension === 'txt' || extension === 'csv') {
    if (size > 8 * 1024 ** 2) throw new Error('Texto demasiado largo');
    const buffer = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        size - offset,
        offset,
      );
      if (bytesRead === 0) throw new Error('Texto incompleto');
      offset += bytesRead;
    }
    const value = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    if (/(?![\t\n\r])\p{Cc}/u.test(value))
      throw new Error('Texto incompatible');
    return extension === 'csv' ? 'text/csv' : 'text/plain';
  }
  if (Object.hasOwn(office, extension))
    return officeMime(path, office[extension as keyof typeof office]);
  throw new Error('Formato no admitido');
}

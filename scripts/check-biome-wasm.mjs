import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { MemoryFileSystem, Workspace } from '@biomejs/wasm-nodejs';

const root = '/photos';
const features = ['format', 'lint'];
const fileSystem = new MemoryFileSystem();
const workspace = Workspace.withFileSystem(fileSystem);

function printDiagnostics(file, content, diagnostics) {
  const bytes = Buffer.from(content);
  for (const { category, description, location, severity } of diagnostics) {
    const line = location.span
      ? `:${bytes.subarray(0, location.span[0]).toString().split('\n').length}`
      : '';
    console.error(`${file}${line} ${category ?? severity}: ${description}`);
  }
}

function requireValidConfiguration(content, diagnostics) {
  if (diagnostics.length === 0) return;
  printDiagnostics('biome.json', content, diagnostics);
  throw new Error('Biome no pudo cargar la configuración del proyecto.');
}

function* projectFiles(projectKey, directory = '.') {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = posix.join(directory, entry.name);
    const path = posix.join(root, file);
    if (entry.isDirectory()) {
      if (
        !workspace.isPathIgnored({
          projectKey,
          path,
          isDirectory: true,
          features: [],
        })
      )
        yield* projectFiles(projectKey, file);
    } else if (entry.isFile()) {
      const { featuresSupported } = workspace.fileFeatures({
        projectKey,
        path,
        features,
      });
      const format = featuresSupported.format === 'supported';
      const lint = featuresSupported.lint === 'supported';
      if (format || lint) yield { file, path, format, lint };
    }
  }
}

function checkProject() {
  const config = readFileSync('biome.json', 'utf8');
  const { projectKey } = workspace.openProject({
    path: root,
    openUninitialized: true,
  });
  const settings = workspace.updateSettings({
    projectKey,
    configuration: JSON.parse(config),
    workspaceDirectory: root,
    moduleGraphResolutionKind: 'modulesAndTypes',
  });
  requireValidConfiguration(config, settings.diagnostics);

  const files = Array.from(projectFiles(projectKey));
  if (files.length === 0) throw new Error('Biome no encontró archivos.');
  for (const { file, path } of files)
    fileSystem.insert(path, readFileSync(file));
  const scan = workspace.scanProject({
    projectKey,
    scanKind: 'project',
    watch: false,
    force: true,
  });
  requireValidConfiguration(config, scan.diagnostics);

  let failed = false;
  for (const { file, path, format, lint } of files) {
    const params = { projectKey, path };
    const content = readFileSync(file, 'utf8');
    workspace.openFile({
      ...params,
      content: { type: 'fromClient', content, version: 0 },
    });
    const { diagnostics, parseErrors } = workspace.pullDiagnostics({
      ...params,
      categories: lint ? ['syntax', 'lint'] : ['syntax'],
      diagnosticLevel: 'information',
    });
    if (diagnostics.length > 0) {
      printDiagnostics(file, content, diagnostics);
      failed = true;
    }
    if (
      format &&
      parseErrors === 0 &&
      workspace.formatFile(params).code !== content
    ) {
      console.error(`${file}: el formato difiere del resultado de Biome.`);
      failed = true;
    }
    workspace.closeFile(params);
  }
  if (failed) process.exitCode = 1;
  else console.log(`Biome comprobó ${files.length} archivos.`);
}

try {
  checkProject();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  workspace.free();
  fileSystem.free();
}

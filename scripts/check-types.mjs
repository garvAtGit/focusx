import ts from 'typescript';
import path from 'node:path';

const configPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, 'tsconfig.json');
if (!configPath) throw new Error('tsconfig.json missing');
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
// Deleted routes can leave stale validators in both dev and build caches.
// next build regenerates them; exclude only generated files from this source check.
const files = parsed.fileNames.filter(file => !file.replaceAll('\\', '/').includes('/.next/'));
const program = ts.createProgram(files, { ...parsed.options, incremental: false, noEmit: true });
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: file => file, getCurrentDirectory: process.cwd, getNewLine: () => '\n',
  }));
  process.exitCode = 1;
} else console.log('Source TypeScript check passed (generated .next validators excluded).');

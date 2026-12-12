// Bundles the Electron main process and the sandboxed preload script with esbuild.
import { build, context } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  alias: { '@shared': path.join(root, 'shared') }
};

const targets = [
  {
    ...common,
    entryPoints: [path.join(root, 'desktop/main/index.ts')],
    outfile: path.join(root, 'dist/main/index.js'),
    external: ['electron', 'better-sqlite3', 'ffmpeg-static']
  },
  {
    // Sandboxed preload: a single self-contained file that only requires "electron".
    ...common,
    entryPoints: [path.join(root, 'desktop/preload/index.ts')],
    outfile: path.join(root, 'dist/preload/index.js'),
    external: ['electron']
  }
];

if (watch) {
  for (const t of targets) await (await context(t)).watch();
} else {
  await Promise.all(targets.map((t) => build(t)));
}

// Dev runner: Vite dev server + esbuild watch + Electron.
import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

const server = await createServer({ configFile: path.join(root, 'desktop/renderer/vite.config.mts') });
await server.listen();
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error('Vite dev server did not start');

await import('./build-main.mjs'); // one-shot build so dist/ exists
spawn(process.execPath, [path.join(root, 'scripts/build-main.mjs'), '--watch'], { stdio: 'inherit' });

const electronPath = require('electron');
const app = spawn(electronPath, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url }
});
app.on('exit', async () => {
  await server.close();
  process.exit(0);
});

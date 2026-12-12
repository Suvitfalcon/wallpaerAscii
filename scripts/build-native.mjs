// Builds the native wallpaper host (Windows only). Needs Visual Studio Build Tools (MSVC) or MinGW-w64 g++.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const dir = path.join(import.meta.dirname, '..', 'native', 'windows-wallpaper-host');
if (process.platform !== 'win32') {
  console.log('The native host can only be built on Windows. The repository ships a prebuilt ascii-live-wallpaper-host.exe in native/windows-wallpaper-host/build/.');
  process.exit(0);
}
const r = spawnSync('cmd.exe', ['/c', 'build.cmd'], { cwd: dir, stdio: 'inherit' });
process.exit(r.status ?? 1);

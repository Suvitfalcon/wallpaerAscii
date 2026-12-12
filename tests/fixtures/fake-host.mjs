// A stand-in for the native wallpaper host: same line-delimited JSON protocol, no Win32.
import readline from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
out({ event: 'ready', version: 'fake', mode: 'classic', build: 1 });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  switch (m.cmd) {
    case 'query': out({ id: m.id, ok: true, displays: [{ id: '1', x: 0, y: 0, w: 1920, h: 1080, primary: true }] }); break;
    case 'attach': out({ id: m.id, ok: true, hwnd: '12345' }); setTimeout(() => out({ event: 'explorer-restarted' }), 20); break;
    case 'fail': out({ id: m.id, ok: false, error: 'nope' }); break;
    case 'hang': break;
    case 'quit': process.exit(0);
    default: out({ id: m.id, ok: true, echo: m });
  }
});

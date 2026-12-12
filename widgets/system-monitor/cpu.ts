import { chrome, clip, pct, statusWord } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const cpuWidget: WidgetDef = {
  type: 'cpu',
  label: 'CPU Monitor',
  description: 'Live processor load with history and per-core bars.',
  defaultSize: { w: 0.2, h: 0.26 },
  defaultRefreshMs: 1000,
  fields: [{ key: 'cores', label: 'Show per-core bars', type: 'bool', default: true }],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'CPU MONITOR');
    const cpu = data.cpu;
    let y = a.y;
    const line = (s: string, c = ctx.color) => { if (y < a.y + a.h) buf.text(a.x, y, clip(s, a.w), c); y++; };
    line(`Usage: ${pct(cpu.usage)}`);
    if (y < a.y + a.h) { buf.bar(a.x, y, a.w, cpu.usage / 100, ctx.style.fill, ctx.color, ctx.dim); y++; }
    line(`STATUS: ${statusWord(cpu.usage / 100)}`, ctx.accent);
    if (y < a.y + a.h) { buf.spark(a.x, y, a.w, cpu.history, 100, ctx.accent); y++; }
    if (ctx.config.cores !== false) {
      for (let i = 0; i < cpu.cores.length && y < a.y + a.h; i++, y++) {
        const label = `C${i}`.padEnd(3);
        buf.text(a.x, y, label, ctx.dim);
        buf.bar(a.x + 3, y, Math.max(3, a.w - 8), cpu.cores[i] / 100, ctx.style.fill, ctx.color, ctx.dim);
        buf.textRight(a.x + a.w, y, pct(cpu.cores[i]), ctx.color);
      }
    }
  }
};

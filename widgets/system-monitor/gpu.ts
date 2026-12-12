import { chrome, clip, fmtBytes, pct, statusWord } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const gpuWidget: WidgetDef = {
  type: 'gpu',
  label: 'GPU Monitor',
  description: 'Graphics load, memory and temperature (NVIDIA or Windows counters).',
  defaultSize: { w: 0.2, h: 0.24 },
  defaultRefreshMs: 2000,
  fields: [],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'GPU MONITOR');
    const g = data.gpu;
    let y = a.y;
    const line = (s: string, c = ctx.color) => { if (y < a.y + a.h) buf.text(a.x, y, clip(s, a.w), c); y++; };
    line(g.name || 'Unknown GPU', ctx.accent);
    if (g.usage === null) {
      line('Usage: N/A');
      line(g.note ?? 'No GPU counters available', ctx.dim);
      return;
    }
    line(`Usage: ${pct(g.usage)}`);
    if (y < a.y + a.h) { buf.bar(a.x, y, a.w, g.usage / 100, ctx.style.fill, ctx.color, ctx.dim); y++; }
    if (g.memUsed !== null && g.memTotal) line(`VRAM: ${fmtBytes(g.memUsed)} / ${fmtBytes(g.memTotal)}`);
    if (g.temp !== null) line(`Temp: ${Math.round(g.temp)}C`);
    line(`STATUS: ${statusWord(g.usage / 100)}`, ctx.accent);
    if (y < a.y + a.h) buf.spark(a.x, y, a.w, g.history, 100, ctx.accent);
  }
};

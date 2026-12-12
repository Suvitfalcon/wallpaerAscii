import { chrome, clip, fmtBytes, pct, statusWord } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const ramWidget: WidgetDef = {
  type: 'ram',
  label: 'RAM Monitor',
  description: 'Memory in use, free and recent history.',
  defaultSize: { w: 0.2, h: 0.2 },
  defaultRefreshMs: 1000,
  fields: [],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'RAM MONITOR');
    const { total, used } = data.ram;
    const frac = total > 0 ? used / total : 0;
    let y = a.y;
    const line = (s: string, c = ctx.color) => { if (y < a.y + a.h) buf.text(a.x, y, clip(s, a.w), c); y++; };
    line(`Used: ${fmtBytes(used)} / ${fmtBytes(total)}`);
    if (y < a.y + a.h) { buf.bar(a.x, y, a.w, frac, ctx.style.fill, ctx.color, ctx.dim); y++; }
    line(`Load: ${pct(frac * 100)}  Free: ${fmtBytes(Math.max(0, total - used))}`);
    line(`STATUS: ${statusWord(frac, 0.9, 0.7)}`, ctx.accent);
    if (y < a.y + a.h) buf.spark(a.x, y, a.w, data.ram.history, 100, ctx.accent);
  }
};

import { chrome, pct } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const batteryWidget: WidgetDef = {
  type: 'battery',
  label: 'Battery Monitor',
  description: 'Charge level and power state.',
  defaultSize: { w: 0.18, h: 0.17 },
  defaultRefreshMs: 5000,
  fields: [],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'BATTERY');
    const b = data.battery;
    let y = a.y;
    if (!b.supported) {
      buf.text(a.x, y, 'No battery detected', ctx.color);
      buf.text(a.x, y + 1, 'STATUS: AC POWER', ctx.accent);
      return;
    }
    const level = Math.min(1, Math.max(0, b.level));
    buf.text(a.x, y, `Charge: ${pct(level * 100)}`, ctx.color);
    y++;
    if (y < a.y + a.h) { buf.bar(a.x, y, a.w, level, ctx.style.fill, level < 0.2 && !b.charging ? 0xff5555 : ctx.color, ctx.dim); y++; }
    if (y < a.y + a.h) { buf.text(a.x, y, `STATUS: ${b.charging ? 'CHARGING' : 'ON BATTERY'}`, ctx.accent); y++; }
    if (y < a.y + a.h && b.minutes !== null) {
      const h = Math.floor(b.minutes / 60);
      buf.text(a.x, y, `${b.charging ? 'Full in' : 'Left'}: ${h}h ${b.minutes % 60}m`, ctx.color);
    }
  }
};

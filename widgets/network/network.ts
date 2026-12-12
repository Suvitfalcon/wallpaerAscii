import { chrome, clip, fmtRate } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const networkWidget: WidgetDef = {
  type: 'network',
  label: 'Network Monitor',
  description: 'Download and upload speed with history.',
  defaultSize: { w: 0.22, h: 0.26 },
  defaultRefreshMs: 1000,
  fields: [],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'NETWORK');
    const n = data.net;
    let y = a.y;
    if (!n.available) {
      buf.text(a.x, y, 'Traffic counters unavailable', ctx.dim);
      if (n.ips[0]) buf.text(a.x, y + 1, clip(`IP: ${n.ips[0]}`, a.w), ctx.color);
      return;
    }
    const max = Math.max(256 * 1024, ...n.downHistory, ...n.upHistory);
    const row = (label: string, rate: number, hist: number[]) => {
      if (y >= a.y + a.h) return;
      buf.text(a.x, y, clip(`${label} ${fmtRate(rate)}`, a.w), ctx.color);
      y++;
      if (y < a.y + a.h) { buf.bar(a.x, y, a.w, rate / max, ctx.style.fill, ctx.color, ctx.dim); y++; }
      if (y < a.y + a.h) { buf.spark(a.x, y, a.w, hist, max, ctx.accent); y++; }
    };
    row('DOWN', n.down, n.downHistory);
    row('UP  ', n.up, n.upHistory);
    if (y < a.y + a.h && n.ips[0]) buf.text(a.x, y, clip(`IP: ${n.ips[0]}`, a.w), ctx.dim);
  }
};

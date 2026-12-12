import { chrome, clip, fmtBytes, pct } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const storageWidget: WidgetDef = {
  type: 'storage',
  label: 'Storage Monitor',
  description: 'Used and free space for every drive.',
  defaultSize: { w: 0.24, h: 0.22 },
  defaultRefreshMs: 15000,
  fields: [],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'STORAGE');
    let y = a.y;
    if (data.storage.drives.length === 0) {
      buf.text(a.x, y, 'No drives reported yet', ctx.dim);
      return;
    }
    for (const d of data.storage.drives) {
      if (y + 1 >= a.y + a.h + 1) break;
      const used = d.total - d.free;
      const frac = d.total > 0 ? used / d.total : 0;
      buf.text(a.x, y, clip(`${d.name}  ${fmtBytes(used)} / ${fmtBytes(d.total)}`, a.w), ctx.color);
      y++;
      if (y < a.y + a.h) {
        buf.bar(a.x, y, Math.max(3, a.w - 5), frac, ctx.style.fill, frac > 0.9 ? 0xff5555 : ctx.color, ctx.dim);
        buf.textRight(a.x + a.w, y, pct(frac * 100), ctx.accent);
        y += 2;
      }
    }
  }
};

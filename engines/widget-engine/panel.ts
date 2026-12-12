import type { PanelDefinition, PanelRow } from '../../shared/types/widgets';
import { findDataSource } from './data-sources';
import { chrome, clip } from './helpers';
import type { WidgetContext, WidgetDef } from './types';

export function readPanel(config: Record<string, unknown>): PanelDefinition {
  const title = typeof config.title === 'string' ? config.title : 'CUSTOM';
  const rows = Array.isArray(config.rows) ? (config.rows as PanelRow[]).slice(0, 24) : [];
  return { title, rows };
}

/** The no-code "Visual Widget Builder" output: a bordered panel listing chosen data sources. */
export const panelWidget: WidgetDef = {
  type: 'panel',
  label: 'Custom Panel',
  description: 'Built with the Visual Widget Builder from any data sources.',
  defaultSize: { w: 0.22, h: 0.24 },
  defaultRefreshMs: 1000,
  fields: [],
  render(ctx: WidgetContext) {
    const { buf, data } = ctx;
    const def = readPanel(ctx.config);
    const a = chrome(ctx, def.title);
    let y = a.y;
    for (const row of def.rows) {
      if (y >= a.y + a.h) break;
      const src = findDataSource(data, row.source);
      if (!src) {
        buf.text(a.x, y++, clip(`${row.label}: ?`, a.w), ctx.dim);
        continue;
      }
      if (row.display === 'bar' && src.fraction) {
        const f = src.fraction(data);
        buf.text(a.x, y, clip(`${row.label}: ${src.text(data)}`, a.w), ctx.color);
        y++;
        if (y < a.y + a.h) { buf.bar(a.x, y, a.w, f ?? 0, ctx.style.fill, ctx.color, ctx.dim); y++; }
      } else if (row.display === 'spark' && src.history) {
        const h = src.history(data);
        buf.text(a.x, y, clip(`${row.label}: ${src.text(data)}`, a.w), ctx.color);
        y++;
        if (h && y < a.y + a.h) { buf.spark(a.x, y, a.w, h.values, h.max, ctx.accent); y++; }
      } else {
        buf.text(a.x, y, clip(`${row.label}: ${src.text(data)}`, a.w), ctx.color);
        y++;
      }
    }
  }
};

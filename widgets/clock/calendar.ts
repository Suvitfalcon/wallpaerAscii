import { cfgBool, chrome } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

/** Returns the weeks of a month as rows of day numbers (0 = empty). Weeks start on Sunday or Monday. */
export function monthGrid(year: number, month: number, mondayFirst: boolean): number[][] {
  const first = new Date(year, month, 1).getDay();
  const offset = mondayFirst ? (first + 6) % 7 : first;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: number[] = Array(offset).fill(0);
  for (let d = 1; d <= days; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(0);
  const weeks: number[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const calendarWidget: WidgetDef = {
  type: 'calendar',
  label: 'Date & Calendar',
  description: 'Current month with today highlighted.',
  defaultSize: { w: 0.18, h: 0.3 },
  defaultRefreshMs: 5000,
  fields: [{ key: 'mondayFirst', label: 'Week starts on Monday', type: 'bool', default: false }],
  render(ctx) {
    const { buf } = ctx;
    const d = new Date(ctx.now);
    const area = chrome(ctx, `${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`);
    const mondayFirst = cfgBool(ctx, 'mondayFirst', false);
    const head = mondayFirst ? 'Mo Tu We Th Fr Sa Su' : 'Su Mo Tu We Th Fr Sa';
    const x0 = area.x + Math.max(0, Math.floor((area.w - head.length) / 2));
    if (area.h < 1) return;
    buf.text(x0, area.y, head, ctx.accent);
    const weeks = monthGrid(d.getFullYear(), d.getMonth(), mondayFirst);
    weeks.forEach((week, wi) => {
      const y = area.y + 1 + wi;
      if (y >= area.y + area.h) return;
      week.forEach((day, di) => {
        if (!day) return;
        const s = day < 10 ? ` ${day}` : String(day);
        const today = day === d.getDate();
        for (let i = 0; i < 2; i++) buf.put(x0 + di * 3 + i, y, s[i], today ? 0x000000 : ctx.color, today ? ctx.accent : undefined);
      });
    });
  }
};

import { cfgBool, chrome, pad2 } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

const DIGITS: Record<string, string[]> = {
  '0': ['###', '# #', '# #', '# #', '###'],
  '1': ['  #', '  #', '  #', '  #', '  #'],
  '2': ['###', '  #', '###', '#  ', '###'],
  '3': ['###', '  #', '###', '  #', '###'],
  '4': ['# #', '# #', '###', '  #', '  #'],
  '5': ['###', '#  ', '###', '  #', '###'],
  '6': ['###', '#  ', '###', '# #', '###'],
  '7': ['###', '  #', '  #', '  #', '  #'],
  '8': ['###', '# #', '###', '# #', '###'],
  '9': ['###', '# #', '###', '  #', '  #'],
  ':': [' ', '#', ' ', '#', ' '],
  ' ': [' ', ' ', ' ', ' ', ' ']
};

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatClock(now: number, hour24: boolean, seconds: boolean): { text: string; suffix: string } {
  const d = new Date(now);
  let h = d.getHours();
  let suffix = '';
  if (!hour24) {
    suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
  }
  const text = `${hour24 ? pad2(h) : String(h)}:${pad2(d.getMinutes())}${seconds ? `:${pad2(d.getSeconds())}` : ''}`;
  return { text, suffix };
}

export const clockWidget: WidgetDef = {
  type: 'clock',
  label: 'Digital Clock',
  description: 'Large ASCII digits with optional seconds and date.',
  defaultSize: { w: 0.2, h: 0.22 },
  defaultRefreshMs: 500,
  fields: [
    { key: 'hour24', label: '24-hour clock', type: 'bool', default: true },
    { key: 'seconds', label: 'Show seconds', type: 'bool', default: true },
    { key: 'showDate', label: 'Show date', type: 'bool', default: true }
  ],
  render(ctx) {
    const { buf } = ctx;
    const area = chrome(ctx, 'CLOCK');
    const { text, suffix } = formatClock(ctx.now, cfgBool(ctx, 'hour24', true), cfgBool(ctx, 'seconds', true));
    const showDate = cfgBool(ctx, 'showDate', true);
    const glyphs = Array.from(text).map((c) => DIGITS[c] ?? DIGITS[' ']);
    const bigW = glyphs.reduce((s, g) => s + g[0].length, 0) + (glyphs.length - 1);
    const dateRows = showDate ? 2 : 0;

    if (area.w >= bigW && area.h >= 5 + dateRows) {
      const top = area.y + Math.floor((area.h - 5 - dateRows) / 2);
      let x = area.x + Math.floor((area.w - bigW) / 2);
      for (const g of glyphs) {
        for (let r = 0; r < 5; r++) buf.text(x, top + r, g[r], ctx.color);
        x += g[0].length + 1;
      }
      if (suffix) buf.text(area.x + area.w - 2, top + 4, suffix, ctx.accent);
      if (showDate) {
        const d = new Date(ctx.now);
        buf.center(top + 6, `${DAYS[d.getDay()]} ${pad2(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, ctx.accent, area.x, area.w);
      }
    } else {
      const y = area.y + Math.floor(area.h / 2);
      buf.center(y, `${text}${suffix ? ` ${suffix}` : ''}`, ctx.color, area.x, area.w);
      if (showDate && area.h >= 2) {
        const d = new Date(ctx.now);
        buf.center(y + 1, `${DAYS[d.getDay()]} ${pad2(d.getDate())} ${MONTHS[d.getMonth()]}`, ctx.accent, area.x, area.w);
      }
    }
  }
};

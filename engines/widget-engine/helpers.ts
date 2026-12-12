import type { ChromeResult, WidgetContext } from './types';

export function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '--';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n >= 100 || i === 0 ? n.toFixed(0) : n.toFixed(1)}${u[i]}`;
}

export function fmtRate(bytesPerSec: number): string {
  return `${fmtBytes(bytesPerSec)}/s`;
}

export function pct(n: number): string {
  return `${Math.round(Math.min(100, Math.max(0, n)))}%`;
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

export function clip(s: string, w: number): string {
  return s.length <= w ? s : w > 2 ? `${s.slice(0, w - 2)}..` : s.slice(0, w);
}

/**
 * Draws the standard widget frame: border, centered upper-case title and a separator line.
 * Returns the inner content rectangle.
 */
export function chrome(ctx: WidgetContext, title: string): ChromeResult {
  const { buf, cols, rows, style } = ctx;
  const t = title.toUpperCase();
  if (style.border === 'none') {
    buf.center(0, clip(t, cols), ctx.accent);
    if (rows > 1) buf.hline(0, 1, cols, '=', ctx.dim);
    return { x: 0, y: 2, w: cols, h: Math.max(0, rows - 2) };
  }
  buf.box(0, 0, cols, rows, style.border, ctx.dim);
  buf.center(1, clip(t, cols - 2), ctx.accent);
  if (rows >= 5) {
    const sep = style.border === 'double' ? '=' : style.border === 'dots' ? '.' : '-';
    buf.hline(1, 2, cols - 2, sep, ctx.dim);
    return { x: 2, y: 3, w: Math.max(0, cols - 4), h: Math.max(0, rows - 4) };
  }
  return { x: 2, y: 2, w: Math.max(0, cols - 4), h: Math.max(0, rows - 3) };
}

export function statusWord(frac: number, hi = 0.85, mid = 0.6): string {
  return frac >= hi ? 'HIGH' : frac >= mid ? 'ACTIVE' : 'IDLE';
}

export function cfgBool(ctx: WidgetContext, key: string, def: boolean): boolean {
  const v = ctx.config[key];
  return typeof v === 'boolean' ? v : def;
}

export function cfgStr(ctx: WidgetContext, key: string, def: string): string {
  const v = ctx.config[key];
  return typeof v === 'string' ? v : def;
}

export function cfgNum(ctx: WidgetContext, key: string, def: number): number {
  const v = ctx.config[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

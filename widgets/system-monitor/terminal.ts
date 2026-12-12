import { cfgBool, cfgStr, chrome, clip, fmtBytes, fmtRate, fmtUptime, pad2, pct } from '../../engines/widget-engine/helpers';
import type { WidgetContext, WidgetDef } from '../../engines/widget-engine/types';

export const DEFAULT_TERMINAL_LINES = [
  '{user}@{host}',
  '----------------',
  'OS:      {os}',
  'Uptime:  {uptime}',
  'CPU:     {cpu.usage} {cpu.model}',
  'RAM:     {ram.used} / {ram.total}',
  'Network: v{net.down} ^{net.up}'
].join('\n');

/** Replaces {tokens} in a template with live values. Unknown tokens are left as written. */
export function expandTemplate(tpl: string, ctx: WidgetContext): string {
  const d = ctx.data;
  const t = new Date(ctx.now);
  const values: Record<string, string> = {
    user: d.host.user,
    host: d.host.host,
    os: d.host.os,
    arch: d.host.arch,
    shell: d.host.shell,
    uptime: fmtUptime(d.host.uptimeSec),
    time: `${pad2(t.getHours())}:${pad2(t.getMinutes())}:${pad2(t.getSeconds())}`,
    date: t.toDateString(),
    'cpu.usage': pct(d.cpu.usage),
    'cpu.model': d.cpu.model,
    'cpu.cores': String(d.cpu.cores.length),
    'ram.used': fmtBytes(d.ram.used),
    'ram.total': fmtBytes(d.ram.total),
    'ram.pct': pct(d.ram.total ? (d.ram.used / d.ram.total) * 100 : 0),
    'gpu.name': d.gpu.name || 'Unknown',
    'gpu.usage': d.gpu.usage === null ? 'N/A' : pct(d.gpu.usage),
    'net.down': fmtRate(d.net.down),
    'net.up': fmtRate(d.net.up),
    'net.ip': d.net.ips[0] ?? 'offline',
    battery: d.battery.supported ? `${Math.round(d.battery.level * 100)}%${d.battery.charging ? ' (charging)' : ''}` : 'AC'
  };
  return tpl.replace(/\{([\w.]+)\}/g, (m, key: string) => values[key] ?? m);
}

export const terminalWidget: WidgetDef = {
  type: 'terminal',
  label: 'Terminal Info',
  description: 'Custom neofetch-style panel. Write your own lines with live {tokens}.',
  defaultSize: { w: 0.3, h: 0.28 },
  defaultRefreshMs: 1000,
  fields: [
    { key: 'prompt', label: 'Prompt line', type: 'text', default: '$ ascii-live --status' },
    { key: 'cursor', label: 'Blinking cursor', type: 'bool', default: true },
    {
      key: 'lines', label: 'Lines', type: 'textarea', default: DEFAULT_TERMINAL_LINES,
      help: 'Tokens: {user} {host} {os} {arch} {shell} {uptime} {time} {date} {cpu.usage} {cpu.model} {cpu.cores} {ram.used} {ram.total} {ram.pct} {gpu.name} {gpu.usage} {net.down} {net.up} {net.ip} {battery}'
    }
  ],
  render(ctx) {
    const { buf } = ctx;
    const a = chrome(ctx, 'TERMINAL');
    let y = a.y;
    const prompt = cfgStr(ctx, 'prompt', '$ ascii-live --status');
    if (prompt) { buf.text(a.x, y, clip(prompt, a.w), ctx.accent); y++; }
    const lines = expandTemplate(cfgStr(ctx, 'lines', DEFAULT_TERMINAL_LINES), ctx).split('\n');
    for (const l of lines) {
      if (y >= a.y + a.h) break;
      buf.text(a.x, y, clip(l, a.w), ctx.color);
      y++;
    }
    if (cfgBool(ctx, 'cursor', true) && y < a.y + a.h && Math.floor(ctx.now / 500) % 2 === 0) buf.text(a.x, y, '_', ctx.accent);
  }
};

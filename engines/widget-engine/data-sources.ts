import type { SystemData } from '../../shared/types/system';
import { fmtBytes, fmtRate, fmtUptime, pad2, pct } from './helpers';

export interface DataSourceDef {
  id: string;
  label: string;
  group: string;
  /** Numeric 0..1 value for bars, if meaningful. */
  fraction?: (d: SystemData) => number | null;
  /** Display string. */
  text: (d: SystemData) => string;
  /** Recent numeric samples for sparklines plus the maximum to scale against. */
  history?: (d: SystemData) => { values: number[]; max: number } | null;
}

function disk(d: SystemData, name: string) {
  return d.storage.drives.find((x) => x.name === name);
}

const STATIC: DataSourceDef[] = [
  {
    id: 'cpu.usage', label: 'CPU usage', group: 'CPU',
    fraction: (d) => d.cpu.usage / 100, text: (d) => pct(d.cpu.usage),
    history: (d) => ({ values: d.cpu.history, max: 100 })
  },
  { id: 'cpu.model', label: 'CPU model', group: 'CPU', text: (d) => d.cpu.model },
  {
    id: 'ram.usage', label: 'RAM usage', group: 'Memory',
    fraction: (d) => (d.ram.total ? d.ram.used / d.ram.total : null), text: (d) => pct(d.ram.total ? (d.ram.used / d.ram.total) * 100 : 0),
    history: (d) => ({ values: d.ram.history, max: 100 })
  },
  { id: 'ram.used', label: 'RAM used', group: 'Memory', text: (d) => `${fmtBytes(d.ram.used)} / ${fmtBytes(d.ram.total)}` },
  {
    id: 'gpu.usage', label: 'GPU usage', group: 'GPU',
    fraction: (d) => (d.gpu.usage === null ? null : d.gpu.usage / 100), text: (d) => (d.gpu.usage === null ? 'N/A' : pct(d.gpu.usage)),
    history: (d) => ({ values: d.gpu.history, max: 100 })
  },
  { id: 'gpu.name', label: 'GPU name', group: 'GPU', text: (d) => d.gpu.name || 'Unknown' },
  { id: 'net.down', label: 'Download speed', group: 'Network', text: (d) => fmtRate(d.net.down), history: (d) => ({ values: d.net.downHistory, max: Math.max(1024, ...d.net.downHistory) }) },
  { id: 'net.up', label: 'Upload speed', group: 'Network', text: (d) => fmtRate(d.net.up), history: (d) => ({ values: d.net.upHistory, max: Math.max(1024, ...d.net.upHistory) }) },
  {
    id: 'battery.level', label: 'Battery level', group: 'Power',
    fraction: (d) => (d.battery.supported ? d.battery.level : null), text: (d) => (d.battery.supported ? pct(d.battery.level * 100) : 'N/A')
  },
  { id: 'time.clock', label: 'Time', group: 'Time', text: (d) => { const t = new Date(d.time); return `${pad2(t.getHours())}:${pad2(t.getMinutes())}:${pad2(t.getSeconds())}`; } },
  { id: 'time.date', label: 'Date', group: 'Time', text: (d) => new Date(d.time).toDateString() },
  { id: 'host.uptime', label: 'Uptime', group: 'System', text: (d) => fmtUptime(d.host.uptimeSec) },
  { id: 'host.name', label: 'Computer name', group: 'System', text: (d) => d.host.host },
  { id: 'host.user', label: 'User name', group: 'System', text: (d) => d.host.user },
  { id: 'host.os', label: 'Operating system', group: 'System', text: (d) => d.host.os }
];

/** All sources available for the current machine, including one per detected drive. */
export function listDataSources(d: SystemData): DataSourceDef[] {
  const out = [...STATIC];
  for (const drive of d.storage.drives) {
    out.push({
      id: `disk:${drive.name}`, label: `Drive ${drive.name} used`, group: 'Storage',
      fraction: (x) => { const dr = disk(x, drive.name); return dr && dr.total ? 1 - dr.free / dr.total : null; },
      text: (x) => { const dr = disk(x, drive.name); return dr ? `${fmtBytes(dr.total - dr.free)} / ${fmtBytes(dr.total)}` : 'N/A'; }
    });
  }
  return out;
}

export function findDataSource(d: SystemData, id: string): DataSourceDef | undefined {
  if (id.startsWith('disk:')) return listDataSources(d).find((s) => s.id === id);
  return STATIC.find((s) => s.id === id);
}

export const STATIC_SOURCE_IDS = STATIC.map((s) => s.id);

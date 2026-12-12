/** Pure parsers for the command / file output the system monitor reads. Kept separate so they can be unit tested. */

export interface NetTotals {
  rx: number;
  tx: number;
}

/** Linux: sums every interface except loopback from /proc/net/dev. */
export function parseProcNetDev(text: string): NetTotals | null {
  let rx = 0, tx = 0, found = false;
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([\w.\-@]+):\s*(\d+)\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)/);
    if (!m || m[1] === 'lo') continue;
    rx += parseInt(m[2], 10);
    tx += parseInt(m[3], 10);
    found = true;
  }
  return found ? { rx, tx } : null;
}

/** Windows: `netstat -e` prints a "Bytes  <received>  <sent>" row (the label is localised, so match two big numbers). */
export function parseNetstatE(text: string): NetTotals | null {
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*\D[^\d]*?\s+(\d{3,})\s+(\d{3,})\s*$/);
    if (m) return { rx: parseInt(m[1], 10), tx: parseInt(m[2], 10) };
  }
  return null;
}

export interface NvidiaSample {
  name: string;
  usage: number;
  memUsedBytes: number;
  memTotalBytes: number;
  temp: number | null;
}

/** nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits */
export function parseNvidiaSmi(text: string): NvidiaSample | null {
  const line = text.split(/\r?\n/).find((l) => l.trim().length > 0);
  if (!line) return null;
  const parts = line.split(',').map((s) => s.trim());
  if (parts.length < 4) return null;
  const usage = parseFloat(parts[1]);
  const used = parseFloat(parts[2]);
  const total = parseFloat(parts[3]);
  if (![usage, used, total].every(Number.isFinite)) return null;
  const temp = parts[4] !== undefined ? parseFloat(parts[4]) : NaN;
  return { name: parts[0], usage, memUsedBytes: used * 1024 * 1024, memTotalBytes: total * 1024 * 1024, temp: Number.isFinite(temp) ? temp : null };
}

/** Reads MemAvailable from /proc/meminfo (bytes). */
export function parseMemAvailable(text: string): number | null {
  const m = text.match(/^MemAvailable:\s+(\d+)\s*kB/m);
  return m ? parseInt(m[1], 10) * 1024 : null;
}

export function pushHistory(arr: number[], v: number, max = 60): void {
  arr.push(v);
  if (arr.length > max) arr.shift();
}

import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import type { SystemData } from '../../shared/types/system';
import { parseMemAvailable, parseNetstatE, parseNvidiaSmi, parseProcNetDev, pushHistory, type NetTotals } from './parsers';
import type { WeatherService } from './weather';

export interface MonitorNeeds {
  gpu: boolean;
  cities: string[];
}

function exec(cmd: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout.toString())));
  });
}

/**
 * Samples real machine data once per second. Slow sources (drives, GPU, weather) run on their own timers
 * and only when a widget needs them.
 */
export class SystemMonitor extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private lastCpu: { idle: number; total: number }[] = [];
  private lastNet: (NetTotals & { at: number }) | null = null;
  private netAvailable = process.platform === 'win32' || process.platform === 'linux';
  private netBusy = false;
  private gpuBusy = false;
  private gpuStrategy: 'nvidia' | 'counters' | 'none' | 'unknown' = 'unknown';
  private lastGpuAt = 0;
  private lastStorageAt = 0;
  private needs: MonitorNeeds = { gpu: false, cities: [] };
  private data: SystemData;

  constructor(private readonly weather: WeatherService, private readonly gpuNameHint: () => string) {
    super();
    const cpus = os.cpus();
    this.data = {
      time: Date.now(),
      cpu: { usage: 0, cores: cpus.map(() => 0), model: (cpus[0]?.model ?? 'CPU').replace(/\s+/g, ' ').trim(), history: [] },
      ram: { total: os.totalmem(), used: 0, history: [] },
      gpu: { available: false, name: '', usage: null, memUsed: null, memTotal: null, temp: null, history: [] },
      net: { down: 0, up: 0, downHistory: [], upHistory: [], ips: [], available: this.netAvailable },
      storage: { drives: [] },
      battery: { supported: false, level: 1, charging: true, minutes: null },
      audio: { active: false, bands: [] },
      weather: {},
      host: { user: os.userInfo().username, host: os.hostname(), os: this.osName(), arch: os.arch(), uptimeSec: os.uptime(), shell: process.env.ComSpec ?? process.env.SHELL ?? 'unknown' }
    };
  }

  setNeeds(n: MonitorNeeds): void {
    this.needs = n;
  }

  get snapshot(): SystemData {
    return this.data;
  }

  start(): void {
    if (this.timer) return;
    this.lastCpu = os.cpus().map((c) => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
    void this.tick();
    this.timer = setInterval(() => void this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private osName(): string {
    if (process.platform === 'win32') {
      const v = (os as unknown as { version?: () => string }).version?.() ?? 'Windows';
      return `${v} (${os.release()})`;
    }
    return `${os.type()} ${os.release()}`;
  }

  private async tick(): Promise<void> {
    const d = this.data;
    d.time = Date.now();
    d.host.uptimeSec = os.uptime();
    this.sampleCpu();
    this.sampleRam();
    this.sampleIps();
    void this.sampleNet();
    if (d.time - this.lastStorageAt > 30_000) {
      this.lastStorageAt = d.time;
      void this.sampleStorage();
    }
    if (this.needs.gpu && d.time - this.lastGpuAt > (this.gpuStrategy === 'counters' ? 4000 : 2000)) {
      this.lastGpuAt = d.time;
      void this.sampleGpu();
    }
    if (this.needs.cities.length) await this.weather.ensure(this.needs.cities, d.time);
    d.weather = this.weather.snapshot();
    this.emit('snapshot', d);
  }

  private sampleCpu(): void {
    const cpus = os.cpus();
    const cores: number[] = [];
    let idleD = 0, totalD = 0;
    cpus.forEach((c, i) => {
      const total = Object.values(c.times).reduce((a, b) => a + b, 0);
      const prev = this.lastCpu[i] ?? { idle: c.times.idle, total };
      const dt = total - prev.total, di = c.times.idle - prev.idle;
      cores.push(dt > 0 ? Math.max(0, Math.min(100, (1 - di / dt) * 100)) : 0);
      idleD += di;
      totalD += dt;
      this.lastCpu[i] = { idle: c.times.idle, total };
    });
    this.data.cpu.cores = cores;
    this.data.cpu.usage = totalD > 0 ? Math.max(0, Math.min(100, (1 - idleD / totalD) * 100)) : 0;
    pushHistory(this.data.cpu.history, this.data.cpu.usage);
  }

  private sampleRam(): void {
    const total = os.totalmem();
    let free = os.freemem();
    if (process.platform === 'linux') {
      try {
        free = parseMemAvailable(fs.readFileSync('/proc/meminfo', 'utf8')) ?? free;
      } catch { /* keep os.freemem */ }
    }
    this.data.ram.total = total;
    this.data.ram.used = Math.max(0, total - free);
    pushHistory(this.data.ram.history, total > 0 ? (this.data.ram.used / total) * 100 : 0);
  }

  private sampleIps(): void {
    const ips: string[] = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
    }
    this.data.net.ips = ips;
  }

  private async readNetTotals(): Promise<NetTotals | null> {
    if (process.platform === 'linux') return parseProcNetDev(fs.readFileSync('/proc/net/dev', 'utf8'));
    if (process.platform === 'win32') return parseNetstatE(await exec('netstat', ['-e'], 3000));
    return null;
  }

  private async sampleNet(): Promise<void> {
    if (this.netBusy || !this.netAvailable) return;
    this.netBusy = true;
    try {
      const t = await this.readNetTotals();
      const now = Date.now();
      if (!t) {
        this.netAvailable = false;
        this.data.net.available = false;
        return;
      }
      if (this.lastNet) {
        const dt = (now - this.lastNet.at) / 1000;
        if (dt > 0.2) {
          this.data.net.down = Math.max(0, (t.rx - this.lastNet.rx) / dt);
          this.data.net.up = Math.max(0, (t.tx - this.lastNet.tx) / dt);
          pushHistory(this.data.net.downHistory, this.data.net.down);
          pushHistory(this.data.net.upHistory, this.data.net.up);
        }
      }
      this.lastNet = { ...t, at: now };
    } catch {
      /* transient failure; try again next tick */
    } finally {
      this.netBusy = false;
    }
  }

  private async sampleStorage(): Promise<void> {
    const roots = process.platform === 'win32' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`) : ['/'];
    const drives: SystemData['storage']['drives'] = [];
    await Promise.all(
      roots.map(async (root) => {
        try {
          const s = await fs.promises.statfs(root);
          const total = s.blocks * s.bsize;
          if (total > 0) drives.push({ name: process.platform === 'win32' ? root.slice(0, 2) : root, total, free: s.bavail * s.bsize });
        } catch { /* drive not present */ }
      })
    );
    drives.sort((a, b) => a.name.localeCompare(b.name));
    this.data.storage.drives = drives;
  }

  private async sampleGpu(): Promise<void> {
    if (this.gpuBusy) return;
    this.gpuBusy = true;
    const g = this.data.gpu;
    try {
      if (this.gpuStrategy === 'unknown' || this.gpuStrategy === 'nvidia') {
        try {
          const out = await exec('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'], 2500);
          const s = parseNvidiaSmi(out);
          if (s) {
            this.gpuStrategy = 'nvidia';
            Object.assign(g, { available: true, name: s.name, usage: s.usage, memUsed: s.memUsedBytes, memTotal: s.memTotalBytes, temp: s.temp, note: undefined });
            pushHistory(g.history, s.usage);
            return;
          }
        } catch {
          if (this.gpuStrategy === 'nvidia') return;
          this.gpuStrategy = process.platform === 'win32' ? 'counters' : 'none';
        }
      }
      if (this.gpuStrategy === 'counters') {
        const script = "(Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage' -ErrorAction Stop).CounterSamples | Measure-Object -Property CookedValue -Sum | Select-Object -ExpandProperty Sum";
        try {
          const out = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 6000);
          const v = parseFloat(out.trim());
          if (Number.isFinite(v)) {
            const usage = Math.max(0, Math.min(100, v));
            Object.assign(g, { available: true, name: this.gpuNameHint() || 'GPU', usage, memUsed: null, memTotal: null, temp: null, note: undefined });
            pushHistory(g.history, usage);
            return;
          }
        } catch {
          this.gpuStrategy = 'none';
        }
      }
      Object.assign(g, { available: false, name: this.gpuNameHint() || 'GPU', usage: null, note: 'No GPU load counters on this system' });
    } finally {
      this.gpuBusy = false;
    }
  }
}

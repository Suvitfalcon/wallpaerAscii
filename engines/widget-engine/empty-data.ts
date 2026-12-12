import type { SystemData } from '../../shared/types/system';

/** A neutral snapshot used before the first real sample arrives. Contains no invented measurements. */
export function emptySystemData(): SystemData {
  return {
    time: Date.now(),
    cpu: { usage: 0, cores: [], model: '', history: [] },
    ram: { total: 0, used: 0, history: [] },
    gpu: { available: false, name: '', usage: null, memUsed: null, memTotal: null, temp: null, history: [] },
    net: { down: 0, up: 0, downHistory: [], upHistory: [], ips: [], available: false },
    storage: { drives: [] },
    battery: { supported: false, level: 1, charging: true, minutes: null },
    audio: { active: false, bands: [] },
    weather: {},
    host: { user: '', host: '', os: '', arch: '', uptimeSec: 0, shell: '' }
  };
}

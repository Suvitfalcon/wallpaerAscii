import type { SystemData } from '@shared/types/system';

/** Data that only the renderer can read: battery (Chromium Battery API) and system audio (loopback capture). */
export const sensors: { battery: SystemData['battery']; audio: SystemData['audio'] } = {
  battery: { supported: false, level: 1, charging: true, minutes: null },
  audio: { active: false, bands: [] }
};

interface BatteryManager extends EventTarget {
  level: number;
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
}

let batteryStarted = false;
export function startBattery(): void {
  if (batteryStarted) return;
  batteryStarted = true;
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
  if (!nav.getBattery) return;
  nav.getBattery().then((b) => {
    const update = () => {
      const noBattery = b.level === 1 && b.charging && b.chargingTime === 0 && !Number.isFinite(b.dischargingTime);
      const t = b.charging ? b.chargingTime : b.dischargingTime;
      sensors.battery = { supported: !noBattery, level: b.level, charging: b.charging, minutes: Number.isFinite(t) && t > 0 ? Math.round(t / 60) : null };
    };
    update();
    for (const ev of ['levelchange', 'chargingchange', 'chargingtimechange', 'dischargingtimechange']) b.addEventListener(ev, update);
  }).catch(() => undefined);
}

const BANDS = 32;
let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let freq: Uint8Array<ArrayBuffer> | null = null;
let audioStarting = false;
let audioTimer: number | null = null;
const smooth = new Float32Array(BANDS);

async function startAudioStream(): Promise<boolean> {
  if (analyser || audioStarting) return !!analyser;
  audioStarting = true;
  try {
    // The main process answers with the system loopback source; the video track is not needed.
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    stream.getVideoTracks().forEach((t) => t.stop());
    if (stream.getAudioTracks().length === 0) throw new Error('No audio track from system capture');
    audioCtx = new AudioContext();
    const src = audioCtx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.6;
    src.connect(analyser);
    freq = new Uint8Array(analyser.frequencyBinCount);
    sensors.audio = { active: false, bands: [] };
    const loop = () => {
      if (!analyser || !freq) return;
      analyser.getByteFrequencyData(freq);
      const bins = freq.length;
      let energy = 0;
      const bands: number[] = [];
      for (let b = 0; b < BANDS; b++) {
        const lo = Math.floor(Math.pow(b / BANDS, 2) * bins * 0.8) + 1;
        const hi = Math.max(lo + 1, Math.floor(Math.pow((b + 1) / BANDS, 2) * bins * 0.8) + 1);
        let sum = 0;
        for (let i = lo; i < hi && i < bins; i++) sum += freq[i];
        const v = sum / ((hi - lo) * 255);
        smooth[b] = Math.max(v, smooth[b] * 0.85);
        energy += smooth[b];
        bands.push(Math.min(1, smooth[b] * 1.4));
      }
      sensors.audio = { active: energy > 0.05, bands };
      audioTimer = window.setTimeout(loop, 33);
    };
    loop();
    return true;
  } catch (e) {
    sensors.audio = { active: false, bands: [], error: e instanceof Error ? e.message : String(e) };
    return false;
  } finally {
    audioStarting = false;
  }
}

/** The main process calls this (with a user gesture) when the page asks for audio capture. */
(window as unknown as { __alStartAudio: () => Promise<boolean> }).__alStartAudio = startAudioStream;

export function ensureAudio(): void {
  if (analyser || audioStarting) return;
  void window.asciiLive.audio.requestCapture().catch((e) => {
    sensors.audio = { active: false, bands: [], error: e instanceof Error ? e.message : 'Audio capture unavailable' };
  });
}

export function stopAudio(): void {
  if (audioTimer) clearTimeout(audioTimer);
  audioTimer = null;
  void audioCtx?.close();
  audioCtx = null;
  analyser = null;
  freq = null;
  sensors.audio = { active: false, bands: [] };
}

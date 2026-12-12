export interface WeatherData {
  city: string;
  tempC: number;
  feelsC: number;
  humidity: number;
  windKph: number;
  code: number;
  description: string;
  icon: 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';
  hiC: number | null;
  loC: number | null;
  updatedAt: number;
  error?: string;
}

export interface SystemData {
  time: number;
  cpu: { usage: number; cores: number[]; model: string; history: number[] };
  ram: { total: number; used: number; history: number[] };
  gpu: {
    available: boolean;
    name: string;
    usage: number | null;
    memUsed: number | null;
    memTotal: number | null;
    temp: number | null;
    history: number[];
    note?: string;
  };
  net: { down: number; up: number; downHistory: number[]; upHistory: number[]; ips: string[]; available: boolean };
  storage: { drives: { name: string; total: number; free: number }[] };
  battery: { supported: boolean; level: number; charging: boolean; minutes: number | null };
  audio: { active: boolean; bands: number[]; error?: string };
  weather: Record<string, WeatherData>;
  host: { user: string; host: string; os: string; arch: string; uptimeSec: number; shell: string };
}

export interface DisplayInfo {
  id: string;
  label: string;
  primary: boolean;
  /** DIP bounds. */
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  /** Physical pixel size. */
  pxWidth: number;
  pxHeight: number;
}

export interface WindowStatus {
  monitorId: string;
  attached: boolean;
  paused: boolean;
  pauseReasons: string[];
  fps: number;
}

export interface WallpaperStatus {
  supported: boolean;
  enabled: boolean;
  hostRunning: boolean;
  hostMode: string;
  hostBuild: number;
  windows: WindowStatus[];
  originalWallpaper: string | null;
  message: string;
}

export interface GpuInfo {
  featureStatus: Record<string, string>;
  renderer: string;
}

export interface StreamRequest {
  wallpaperId: number;
  fps: number;
  cols: number;
  rows: number;
  contentCols: number;
  contentRows: number;
  padX: number;
  padY: number;
  cropX: number;
  cropY: number;
  paused: boolean;
}

export interface StreamStarted {
  sessionId: number;
}

export interface FramePacket {
  sessionId: number;
  index: number;
  ptsMs: number;
  data: Uint8Array;
}

export interface StreamError {
  sessionId: number;
  message: string;
}

export interface PerfReport {
  avgFrameMs: number;
  fps: number;
  targetFps: number;
  monitorId: string;
  visible: boolean;
}

export type SdkFetchResult = { ok: true; status: number; text: string } | { ok: false; error: string };

import { create } from 'zustand';
import { PERF_PRESET_VALUES } from '@shared/constants/render';
import type { RenderSettings } from '@shared/types/render';
import type { RenderState, ThemeDef } from '@shared/types/state';
import type { DisplayInfo, SystemData, WallpaperStatus } from '@shared/types/system';
import type { WidgetCreateInput, WidgetLayout, WidgetPatch } from '@shared/types/widgets';
import { emptySystemData } from '../../../../engines/widget-engine/empty-data';

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

interface RenderStore {
  state: RenderState | null;
  system: SystemData;
  displays: DisplayInfo[];
  monitorId: string;
  status: WallpaperStatus | null;
  themes: ThemeDef[];
  selectedWidget: number | null;
  error: string | null;
  notice: string | null;

  init(): Promise<void>;
  setError(msg: string | null): void;
  setNotice(msg: string | null): void;
  selectMonitor(id: string): void;
  selectWidget(id: number | null): void;
  patch(patch: Partial<RenderSettings>): void;
  preset(p: 'low' | 'balanced' | 'high'): Promise<void>;
  setState(s: RenderState): void;
  refreshStatus(): Promise<void>;
  createWidget(input: Omit<WidgetCreateInput, 'monitorIds'>): Promise<void>;
  updateWidget(id: number, patch: WidgetPatch): void;
  setLayoutLocal(id: number, monitorId: string, layout: WidgetLayout): void;
  commitLayout(id: number, monitorId: string, layout: WidgetLayout | null): Promise<void>;
  duplicateWidget(id: number): Promise<void>;
  removeWidget(id: number): Promise<void>;
  loadThemes(): Promise<void>;
}

let pendingPatch: Partial<RenderSettings> = {};
let patchTimer: number | undefined;
const widgetPatchTimers = new Map<number, number>();

export const useRenderStore = create<RenderStore>((set, get) => ({
  state: null,
  system: emptySystemData(),
  displays: [],
  monitorId: '',
  status: null,
  themes: [],
  selectedWidget: null,
  error: null,
  notice: null,

  init: async () => {
    const api = window.asciiLive;
    try {
      const [state, displays, system, status, themes] = await Promise.all([
        api.getState(), api.system.displays(), api.system.get(), api.wallpaper.status(), api.themes.list()
      ]);
      const primary = displays.find((d) => d.primary) ?? displays[0];
      set({ state, displays, system, status, themes, monitorId: get().monitorId || primary?.id || 'primary' });
    } catch (e) {
      set({ error: clean(e) });
    }
    api.onState((s) => set({ state: s }));
    api.system.onSnapshot((s) => set({ system: s }));
    api.wallpaper.onStatus((s) => set({ status: s }));
    window.setInterval(() => void api.system.displays().then((d) => set({ displays: d })).catch(() => undefined), 5000);
  },

  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),
  selectMonitor: (monitorId) => set({ monitorId }),
  selectWidget: (selectedWidget) => set({ selectedWidget }),

  setState: (state) => set({ state }),

  patch: (patch) => {
    const s = get().state;
    if (!s) return;
    // Apply immediately so the live preview reacts on the very next frame, then persist after a short pause.
    set({ state: { ...s, settings: { ...s.settings, ...patch }, preset: 'custom', effective: { ...s.effective, fps: patch.fps ?? s.effective.fps, cellSize: patch.cellSize ?? s.effective.cellSize, resolution: patch.resolution ?? s.effective.resolution } } });
    pendingPatch = { ...pendingPatch, ...patch };
    window.clearTimeout(patchTimer);
    patchTimer = window.setTimeout(async () => {
      const send = pendingPatch;
      pendingPatch = {};
      try {
        const res = await window.asciiLive.patchRender(send);
        if (Object.keys(pendingPatch).length === 0) set({ state: res });
      } catch (e) {
        set({ error: clean(e) });
        void window.asciiLive.getState().then((st) => set({ state: st }));
      }
    }, 90);
  },

  preset: async (p) => {
    const s = get().state;
    if (s) {
      const v = PERF_PRESET_VALUES[p];
      set({ state: { ...s, settings: { ...s.settings, ...v }, preset: p, effective: { ...s.effective, fps: v.fps, cellSize: v.cellSize, resolution: v.resolution } } });
    }
    try {
      set({ state: await window.asciiLive.applyPreset(p) });
    } catch (e) {
      set({ error: clean(e) });
    }
  },

  refreshStatus: async () => set({ status: await window.asciiLive.wallpaper.status() }),

  createWidget: async (input) => {
    const { displays } = get();
    try {
      set({ state: await window.asciiLive.widgets.create({ ...input, monitorIds: displays.map((d) => d.id) }) });
      const s = get().state;
      const last = s?.widgets[s.widgets.length - 1];
      if (last) set({ selectedWidget: last.id });
    } catch (e) {
      set({ error: clean(e) });
    }
  },

  updateWidget: (id, patch) => {
    const s = get().state;
    if (!s) return;
    set({
      state: {
        ...s,
        widgets: s.widgets.map((w) => (w.id === id ? { ...w, ...patch, style: { ...w.style, ...patch.style }, config: patch.config ?? w.config } : w))
      }
    });
    window.clearTimeout(widgetPatchTimers.get(id));
    widgetPatchTimers.set(
      id,
      window.setTimeout(() => {
        window.asciiLive.widgets.update(id, patch).then((st) => {
          widgetPatchTimers.delete(id);
          void st;
        }).catch((e) => set({ error: clean(e) }));
      }, 200)
    );
  },

  setLayoutLocal: (id, monitorId, layout) => {
    const s = get().state;
    if (!s) return;
    set({ state: { ...s, widgets: s.widgets.map((w) => (w.id === id ? { ...w, layouts: { ...w.layouts, [monitorId]: layout } } : w)) } });
  },

  commitLayout: async (id, monitorId, layout) => {
    try {
      const st = await window.asciiLive.widgets.setLayout(id, monitorId, layout);
      set({ state: st });
    } catch (e) {
      set({ error: clean(e) });
    }
  },

  duplicateWidget: async (id) => {
    try {
      set({ state: await window.asciiLive.widgets.duplicate(id) });
    } catch (e) {
      set({ error: clean(e) });
    }
  },

  removeWidget: async (id) => {
    try {
      set({ state: await window.asciiLive.widgets.remove(id), selectedWidget: get().selectedWidget === id ? null : get().selectedWidget });
    } catch (e) {
      set({ error: clean(e) });
    }
  },

  loadThemes: async () => set({ themes: await window.asciiLive.themes.list() })
}));

export function useCurrentDisplay(): DisplayInfo | undefined {
  const displays = useRenderStore((s) => s.displays);
  const id = useRenderStore((s) => s.monitorId);
  return displays.find((d) => d.id === id) ?? displays[0];
}

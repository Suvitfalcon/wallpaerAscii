import { create } from 'zustand';
import { DEFAULT_SETTINGS, ACCENT_THEMES } from '@shared/constants/defaults';
import type { AppInfo, AppSettings, ProfileSummary, SettingsKey } from '@shared/types/settings';

export type PageId = 'dashboard' | 'wallpaper' | 'widgets' | 'appearance' | 'inspector' | 'developer' | 'settings';

interface AppState {
  page: PageId;
  ready: boolean;
  error: string | null;
  info: AppInfo | null;
  settings: AppSettings;
  profiles: ProfileSummary[];

  navigate: (page: PageId) => void;
  init: () => Promise<void>;
  setError: (msg: string | null) => void;
  updateSetting: <K extends SettingsKey>(key: K, value: AppSettings[K]) => Promise<void>;
  refreshProfiles: () => Promise<void>;
  createProfile: (name: string) => Promise<void>;
  activateProfile: (id: number) => Promise<void>;
  renameProfile: (id: number, name: string) => Promise<void>;
  deleteProfile: (id: number) => Promise<void>;
}

export function resolveAccent(s: AppSettings): string {
  return s.accentTheme === 'custom' ? s.customAccent : ACCENT_THEMES[s.accentTheme].color;
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e));

export const useAppStore = create<AppState>((set, get) => {
  const profileOp = (fn: () => Promise<ProfileSummary[]>) => async () => {
    try {
      set({ profiles: await fn(), error: null });
    } catch (e) {
      set({ error: errorMessage(e) });
    }
  };
  return {
    page: 'dashboard',
    ready: false,
    error: null,
    info: null,
    settings: DEFAULT_SETTINGS,
    profiles: [],

    navigate: (page) => set({ page }),
    setError: (error) => set({ error }),

    init: async () => {
      try {
        const [info, settings, profiles] = await Promise.all([window.asciiLive.getAppInfo(), window.asciiLive.getSettings(), window.asciiLive.listProfiles()]);
        set({ info, settings, profiles, ready: true, error: null });
        window.asciiLive.onSettingsChanged((s) => set({ settings: s }));
      } catch (e) {
        set({ error: errorMessage(e), ready: true });
      }
    },

    updateSetting: async (key, value) => {
      const previous = get().settings;
      set({ settings: { ...previous, [key]: value } });
      try {
        set({ settings: await window.asciiLive.setSetting(key, value), error: null });
      } catch (e) {
        set({ settings: previous, error: errorMessage(e) });
      }
    },

    refreshProfiles: profileOp(() => window.asciiLive.listProfiles()),
    createProfile: (name) => profileOp(() => window.asciiLive.createProfile(name))(),
    activateProfile: (id) => profileOp(() => window.asciiLive.activateProfile(id))(),
    renameProfile: (id, name) => profileOp(() => window.asciiLive.renameProfile(id, name))(),
    deleteProfile: (id) => profileOp(() => window.asciiLive.deleteProfile(id))()
  };
});

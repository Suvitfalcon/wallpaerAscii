import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '@shared/constants/ipc';
import type { AsciiLiveApi } from '@shared/types/api';

const inv = <T>(channel: string, ...args: unknown[]): Promise<T> => ipcRenderer.invoke(channel, ...args) as Promise<T>;

function on<T extends unknown[]>(channel: string, listener: (...args: T) => void): () => void {
  const handler = (_e: Electron.IpcRendererEvent, ...args: unknown[]) => listener(...(args as T));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api: AsciiLiveApi = {
  getAppInfo: () => inv(IPC.appInfo),
  getSettings: () => inv(IPC.settingsGetAll),
  setSetting: (key, value) => inv(IPC.settingsSet, key, value),
  onSettingsChanged: (l) => on(IPC.settingsChanged, l),

  listProfiles: () => inv(IPC.profilesList),
  createProfile: (name) => inv(IPC.profilesCreate, name),
  activateProfile: (id) => inv(IPC.profilesActivate, id),
  renameProfile: (id, name) => inv(IPC.profilesRename, id, name),
  deleteProfile: (id) => inv(IPC.profilesDelete, id),

  window: {
    minimize: () => ipcRenderer.send(IPC.windowMinimize),
    toggleMaximize: () => ipcRenderer.send(IPC.windowToggleMaximize),
    close: () => ipcRenderer.send(IPC.windowClose)
  },

  getState: () => inv(IPC.stateGet),
  onState: (l) => on(IPC.stateChanged, l),
  patchRender: (patch) => inv(IPC.renderPatch, patch),
  applyPreset: (p) => inv(IPC.renderPreset, p),
  onPause: (l) => on(IPC.renderPause, l),
  reportPerf: (r) => ipcRenderer.send(IPC.perfReport, r),

  wallpaper: {
    pickAndImport: () => inv(IPC.wallpaperPick),
    list: () => inv(IPC.wallpaperList),
    activate: (id) => inv(IPC.wallpaperActivate, id),
    remove: (id) => inv(IPC.wallpaperRemove, id),
    thumbnail: (id) => inv(IPC.wallpaperThumb, id),
    status: () => inv(IPC.wallpaperStatus),
    setEnabled: (b) => inv(IPC.wallpaperSetEnabled, b),
    restoreOriginal: () => inv(IPC.wallpaperRestore),
    onStatus: (l) => on(IPC.wallpaperStatusChanged, l)
  },

  video: {
    start: (req) => inv(IPC.videoStart, req),
    control: (id, action) => inv(IPC.videoControl, id, action),
    onFrame: (l) => on(IPC.videoFrame, l),
    onError: (l) => on(IPC.videoError, l)
  },

  widgets: {
    create: (input) => inv(IPC.widgetsCreate, input),
    update: (id, patch) => inv(IPC.widgetsUpdate, id, patch),
    setLayout: (id, monitorId, layout) => inv(IPC.widgetsLayout, id, monitorId, layout),
    duplicate: (id) => inv(IPC.widgetsDuplicate, id),
    remove: (id) => inv(IPC.widgetsRemove, id)
  },
  custom: {
    list: () => inv(IPC.customList),
    save: (def) => inv(IPC.customSave, def),
    remove: (id) => inv(IPC.customRemove, id),
    setPermissions: (id, perms) => inv(IPC.customPermissions, id, perms)
  },

  themes: {
    list: () => inv(IPC.themesList),
    apply: (id) => inv(IPC.themesApply, id),
    saveCurrent: (name) => inv(IPC.themesSave, name),
    remove: (id) => inv(IPC.themesDelete, id)
  },

  system: {
    get: () => inv(IPC.systemGet),
    onSnapshot: (l) => on(IPC.systemSnapshot, l),
    displays: () => inv(IPC.systemDisplays),
    gpu: () => inv(IPC.systemGpu)
  },

  sdk: {
    fetch: (id, url) => inv(IPC.sdkFetch, id, url),
    fsRead: (id, name) => inv(IPC.sdkFsRead, id, name),
    fsWrite: (id, name, data) => inv(IPC.sdkFsWrite, id, name, data),
    fsList: (id) => inv(IPC.sdkFsList, id)
  },

  data: {
    exportProfile: () => inv(IPC.dataExport),
    importProfile: () => inv(IPC.dataImport)
  },

  audio: { requestCapture: () => inv(IPC.audioCapture) }
};

contextBridge.exposeInMainWorld('asciiLive', api);

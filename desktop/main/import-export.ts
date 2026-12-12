import { dialog, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { EXPORT_FORMAT, EXPORT_VERSION, MAX_IMPORT_BYTES, parseProfileImport, type ExportedProfile } from '@shared/utils/profile-io';
import { mediaTypeForExt } from '../../engines/video-engine/probe';
import { WIDGET_REGISTRY } from '../../engines/widget-engine/registry';
import type { CustomWidgetRepository, ProfileRepository, RenderRepository, WallpaperRepository, WidgetRepository } from './repositories';
import type { RenderStateService } from './render-state';

interface Deps {
  profiles: ProfileRepository;
  render: RenderRepository;
  wallpapers: WallpaperRepository;
  widgets: WidgetRepository;
  custom: CustomWidgetRepository;
  state: RenderStateService;
  monitorIds: () => string[];
}

export class ImportExportService {
  constructor(private readonly d: Deps) {}

  /** Code widgets point at a custom widget by database id, which means nothing on another machine: export its name instead. */
  private exportConfig(type: string, config: Record<string, unknown>): Record<string, unknown> {
    if (type !== 'code') return config;
    const { customWidgetId, ...rest } = config;
    const def = typeof customWidgetId === 'number' ? this.d.custom.get(customWidgetId) : null;
    return def ? { ...rest, customWidgetName: def.name } : rest;
  }

  buildExport(): ExportedProfile {
    const profile = this.d.profiles.active();
    const wp = this.d.wallpapers.active(profile.id);
    const monitors = this.d.monitorIds();
    return {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      name: profile.name,
      render: this.d.render.get(profile.id),
      wallpaper: wp ? { sourcePath: wp.sourcePath, originalName: wp.originalName, type: wp.type, info: wp.info } : null,
      widgets: this.d.widgets.list(profile.id).map((w) => ({
        type: w.type, name: w.name, config: this.exportConfig(w.type, w.config), style: w.style, visible: w.visible, locked: w.locked, opacity: w.opacity, refreshMs: w.refreshMs,
        layout: w.layouts[monitors[0]] ?? Object.values(w.layouts)[0] ?? { x: 0.05, y: 0.08, w: 0.2, h: 0.2, z: 0 }
      })),
      customWidgets: this.d.custom.list().map((c) => ({ name: c.name, kind: c.kind, definition: c.definition, language: c.language }))
    };
  }

  async exportToFile(parent: BrowserWindow | null): Promise<string | null> {
    const opts: Electron.SaveDialogOptions = {
      title: 'Export profile',
      defaultPath: `${this.d.profiles.active().name.replace(/[^\w\- ]/g, '_')}.asciilive.json`,
      filters: [{ name: 'ASCII LIVE profile', extensions: ['json'] }]
    };
    const res = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (res.canceled || !res.filePath) return null;
    await fs.promises.writeFile(res.filePath, JSON.stringify(this.buildExport(), null, 2), 'utf8');
    return res.filePath;
  }

  async importFromFile(parent: BrowserWindow | null): Promise<boolean> {
    const opts: Electron.OpenDialogOptions = { title: 'Import profile', properties: ['openFile'], filters: [{ name: 'ASCII LIVE profile', extensions: ['json'] }] };
    const res = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return false;
    const stat = await fs.promises.stat(res.filePaths[0]);
    if (stat.size > MAX_IMPORT_BYTES) throw new Error('That file is too large to be a profile');
    this.applyImport(parseProfileImport(await fs.promises.readFile(res.filePaths[0], 'utf8')));
    return true;
  }

  /** Creates a new profile from validated data and switches to it. Imported code widgets never get permissions. */
  applyImport(p: ExportedProfile): void {
    const profileId = this.d.profiles.createReturningId(p.name);
    this.d.render.patch(profileId, p.render);

    if (p.wallpaper) {
      const w = p.wallpaper;
      const ok = mediaTypeForExt(path.extname(w.sourcePath)) === w.type && fs.existsSync(w.sourcePath) && fs.statSync(w.sourcePath).isFile();
      if (ok) this.d.wallpapers.add(profileId, { sourcePath: w.sourcePath, originalName: w.originalName, type: w.type, info: w.info });
    }

    // A same-named custom widget is reused only if its code is identical; otherwise the import is saved under a new name.
    const idByName = new Map<string, number>();
    for (const c of p.customWidgets) {
      const same = this.d.custom.list().find((e) => e.name === c.name && e.definition === c.definition && e.kind === c.kind);
      if (same) {
        idByName.set(c.name, same.id);
        continue;
      }
      const taken = new Set(this.d.custom.list().map((e) => e.name));
      let name = c.name;
      for (let n = 1; taken.has(name); n++) name = `${c.name.slice(0, 32)} (imported${n > 1 ? ` ${n}` : ''})`;
      const saved = this.d.custom.save({ ...c, name, permissions: [] }).find((e) => e.name === name);
      if (saved) idByName.set(c.name, saved.id);
    }

    const monitors = this.d.monitorIds();
    const styleDefaults = this.d.state.widgetStyleDefaults();
    for (const w of p.widgets) {
      const def = WIDGET_REGISTRY[w.type];
      let config = w.config;
      if (w.type === 'code') {
        const { customWidgetName, customWidgetId: _drop, ...rest } = config;
        void _drop;
        const id = typeof customWidgetName === 'string' ? idByName.get(customWidgetName) : undefined;
        if (id === undefined) continue; // its code was not part of the file
        config = { ...rest, customWidgetId: id };
      }
      const created = this.d.widgets.create(
        profileId,
        { type: w.type, name: w.name, config, style: w.style, refreshMs: w.refreshMs, monitorIds: monitors.length ? monitors : ['primary'], layout: w.layout },
        { label: def.label, size: def.defaultSize, refreshMs: def.defaultRefreshMs, config: {}, style: styleDefaults }
      );
      this.d.widgets.update(profileId, created.id, { visible: w.visible, locked: w.locked, opacity: w.opacity });
    }
    this.d.profiles.activate(profileId);
    this.d.state.quality.reset();
    this.d.state.commit();
  }
}

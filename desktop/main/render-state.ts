import { EventEmitter } from 'node:events';
import { ACCENT_THEMES } from '@shared/constants/defaults';
import { PERF_PRESET_VALUES } from '@shared/constants/render';
import type { RenderSettings } from '@shared/types/render';
import type { PerformancePreset } from '@shared/types/settings';
import type { RenderState } from '@shared/types/state';
import type { PerfReport } from '@shared/types/system';
import type { WidgetCreateInput, WidgetLayout, WidgetStyle } from '@shared/types/widgets';
import { lighten } from '@shared/utils/color';
import { validateWidgetType, DEFAULT_WIDGET_STYLE } from '@shared/utils/widget-validate';
import { DynamicQuality, effectiveRender, presetFor } from '../../engines/system-engine/performance';
import { WIDGET_REGISTRY, defaultConfig } from '../../engines/widget-engine/registry';
import type {
  CustomWidgetRepository, KvRepository, ProfileRepository, RenderRepository, SettingsRepository, ThemeRepository, WallpaperRepository, WidgetRepository
} from './repositories';

export interface StateDeps {
  profiles: ProfileRepository;
  settings: SettingsRepository;
  render: RenderRepository;
  wallpapers: WallpaperRepository;
  widgets: WidgetRepository;
  custom: CustomWidgetRepository;
  themes: ThemeRepository;
  kv: KvRepository;
}

/**
 * Builds the RenderState every window draws from, and applies changes to it.
 * Emits 'changed' (state, originWebContentsId) after each mutation so other windows follow.
 */
export class RenderStateService extends EventEmitter {
  private rev = 0;
  private onBattery = false;
  readonly quality = new DynamicQuality();

  constructor(private readonly d: StateDeps) {
    super();
  }

  accent(): string {
    const s = this.d.settings.getAll();
    return s.accentTheme === 'custom' ? s.customAccent : ACCENT_THEMES[s.accentTheme].color;
  }

  build(): RenderState {
    const profile = this.d.profiles.active();
    const settings = this.d.render.get(profile.id);
    const app = this.d.settings.getAll();
    return {
      rev: this.rev,
      profileId: profile.id,
      profileName: profile.name,
      wallpaper: this.d.wallpapers.active(profile.id),
      settings,
      effective: effectiveRender(settings, this.quality.level, { onBattery: this.onBattery, batterySaver: app.batterySaver }),
      preset: presetFor(settings),
      accent: this.accent(),
      widgets: this.d.widgets.list(profile.id),
      customWidgets: this.d.custom.list()
    };
  }

  /** Bumps the revision and tells every window except the one that made the change. */
  commit(originId?: number): RenderState {
    this.rev++;
    const state = this.build();
    if (state.preset !== this.d.settings.getAll().performancePreset) this.d.settings.set('performancePreset', state.preset);
    this.emit('changed', state, originId);
    return state;
  }

  patchRender(patch: unknown, originId?: number): RenderState {
    this.d.render.patch(this.d.profiles.active().id, patch);
    return this.commit(originId);
  }

  applyPreset(preset: Exclude<PerformancePreset, 'custom'>, originId?: number): RenderState {
    const values = PERF_PRESET_VALUES[preset];
    if (!values) throw new Error('Unknown preset');
    this.quality.reset();
    this.d.render.patch(this.d.profiles.active().id, values as Partial<RenderSettings>);
    return this.commit(originId);
  }

  setOnBattery(v: boolean): void {
    if (this.onBattery === v) return;
    this.onBattery = v;
    this.commit();
  }

  /** Feeds a renderer frame-time report to dynamic quality; re-broadcasts when the level changes. */
  perf(report: PerfReport): void {
    if (this.quality.report(report)) this.commit();
  }

  widgetStyleDefaults(): WidgetStyle {
    const accent = this.accent();
    return { ...DEFAULT_WIDGET_STYLE, color: accent, accent: lighten(accent, 0.6) };
  }

  createWidget(input: WidgetCreateInput, originId?: number): RenderState {
    const type = validateWidgetType(input.type);
    const def = WIDGET_REGISTRY[type];
    this.d.widgets.create(this.d.profiles.active().id, input, {
      label: def.label,
      size: def.defaultSize,
      refreshMs: def.defaultRefreshMs,
      config: defaultConfig(type),
      style: this.widgetStyleDefaults()
    });
    return this.commit(originId);
  }

  updateWidget(id: unknown, patch: unknown, originId?: number): RenderState {
    this.d.widgets.update(this.d.profiles.active().id, id, patch);
    return this.commit(originId);
  }

  setWidgetLayout(id: unknown, monitorId: unknown, layout: WidgetLayout | null, originId?: number): RenderState {
    this.d.widgets.setLayout(this.d.profiles.active().id, id, monitorId, layout);
    return this.commit(originId);
  }

  duplicateWidget(id: unknown, originId?: number): RenderState {
    this.d.widgets.duplicate(this.d.profiles.active().id, id);
    return this.commit(originId);
  }

  removeWidget(id: unknown, originId?: number): RenderState {
    this.d.widgets.remove(this.d.profiles.active().id, id);
    return this.commit(originId);
  }

  applyTheme(themeId: unknown, originId?: number): RenderState {
    const t = this.d.themes.get(themeId);
    const profileId = this.d.profiles.active().id;
    this.d.settings.set('accentTheme', 'custom');
    this.d.settings.set('customAccent', t.accent);
    this.d.render.patch(profileId, { colorMode: t.wallpaperColor, customColor: t.customColor });
    for (const w of this.d.widgets.list(profileId)) this.d.widgets.update(profileId, w.id, { style: { color: t.widgetColor, accent: t.widgetAccent } });
    return this.commit(originId);
  }

  /** Which live data the widgets on screen need (so the monitor only does expensive sampling when useful). */
  needs(): { gpu: boolean; cities: string[] } {
    const widgets = this.d.widgets.list(this.d.profiles.active().id).filter((w) => w.visible);
    const cities = new Set<string>();
    for (const w of widgets) if (w.type === 'weather' && typeof w.config.city === 'string' && w.config.city.trim()) cities.add(w.config.city.trim());
    return { gpu: widgets.some((w) => w.type === 'gpu' || (w.type === 'panel' && JSON.stringify(w.config).includes('gpu.'))), cities: [...cities] };
  }

  syncMonitors(primaryId: string, ids: string[]): void {
    const profileId = this.d.profiles.active().id;
    for (const id of ids) if (id !== primaryId) this.d.widgets.cloneLayoutsForMonitor(profileId, primaryId, id);
  }
}

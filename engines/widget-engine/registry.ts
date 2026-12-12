import { batteryWidget } from '../../widgets/system-monitor/battery';
import { calendarWidget } from '../../widgets/clock/calendar';
import { clockWidget } from '../../widgets/clock/clock';
import { cpuWidget } from '../../widgets/system-monitor/cpu';
import { goalsWidget } from '../../widgets/goals/goals';
import { gpuWidget } from '../../widgets/system-monitor/gpu';
import { musicWidget } from '../../widgets/music/music';
import { networkWidget } from '../../widgets/network/network';
import { ramWidget } from '../../widgets/system-monitor/ram';
import { storageWidget } from '../../widgets/system-monitor/storage';
import { terminalWidget } from '../../widgets/system-monitor/terminal';
import { weatherWidget } from '../../widgets/weather/weather';
import type { WidgetType } from '../../shared/types/widgets';
import { panelWidget } from './panel';
import type { WidgetDef } from './types';

const codeWidget: WidgetDef = {
  type: 'code',
  label: 'Custom Code Widget',
  description: 'A sandboxed JavaScript/TypeScript widget from Developer Studio.',
  defaultSize: { w: 0.22, h: 0.24 },
  defaultRefreshMs: 1000,
  fields: [],
  render() {
    /* rendered by the sandbox host */
  }
};

export const WIDGET_REGISTRY: Record<WidgetType, WidgetDef> = {
  clock: clockWidget,
  calendar: calendarWidget,
  cpu: cpuWidget,
  ram: ramWidget,
  gpu: gpuWidget,
  network: networkWidget,
  weather: weatherWidget,
  music: musicWidget,
  goals: goalsWidget,
  battery: batteryWidget,
  storage: storageWidget,
  terminal: terminalWidget,
  panel: panelWidget,
  code: codeWidget
};

/** The 12 widgets in the gallery (panel and code widgets come from the builder / Developer Studio). */
export const GALLERY_TYPES: WidgetType[] = [
  'clock', 'calendar', 'cpu', 'ram', 'gpu', 'network', 'weather', 'music', 'goals', 'battery', 'storage', 'terminal'
];

export function defaultConfig(type: WidgetType): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of WIDGET_REGISTRY[type].fields) out[f.key] = JSON.parse(JSON.stringify(f.default));
  return out;
}

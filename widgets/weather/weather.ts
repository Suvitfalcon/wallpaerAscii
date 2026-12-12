import { cfgStr, chrome, clip } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';
import type { WeatherData } from '../../shared/types/system';

export const WEATHER_ICONS: Record<WeatherData['icon'], string[]> = {
  sun: ['   \\ | /   ', '    .-.    ', ' -- (   ) -- ', '    `-\'    ', '   / | \\   '],
  partly: ['  \\  /     ', '_ /"".-.   ', '  \\_(   ). ', '  /(___(__)', '           '],
  cloud: ['           ', '    .--.   ', ' .-(    ). ', '(___.__)__)', '           '],
  fog: ['           ', ' _ - _ - _ ', '  _ - _ -  ', ' _ - _ - _ ', '           '],
  rain: ['    .-.    ', '   (   ).  ', '  (___(__) ', '   \' \' \' \'  ', '  \' \' \' \'   '],
  snow: ['    .-.    ', '   (   ).  ', '  (___(__) ', '   *  *  *  ', '  *  *  *   '],
  storm: ['    .-.    ', '   (   ).  ', '  (___(__) ', '   /_/ /_/  ', '    /  /    ']
};

export function weatherKey(city: string): string {
  return city.trim().toLowerCase();
}

export const weatherWidget: WidgetDef = {
  type: 'weather',
  label: 'Weather',
  description: 'Current conditions from Open-Meteo (no account needed).',
  defaultSize: { w: 0.22, h: 0.3 },
  defaultRefreshMs: 5000,
  fields: [
    { key: 'city', label: 'City', type: 'text', default: 'London' },
    { key: 'units', label: 'Units', type: 'select', default: 'C', options: [{ value: 'C', label: 'Celsius' }, { value: 'F', label: 'Fahrenheit' }] }
  ],
  render(ctx) {
    const { buf, data } = ctx;
    const city = cfgStr(ctx, 'city', 'London');
    const a = chrome(ctx, 'WEATHER');
    const w = data.weather[weatherKey(city)];
    if (!w) {
      buf.text(a.x, a.y, clip(`Loading ${city}...`, a.w), ctx.dim);
      return;
    }
    if (w.error && !w.description) {
      buf.text(a.x, a.y, clip(`${city}: ${w.error}`, a.w), 0xff5555);
      return;
    }
    const f = cfgStr(ctx, 'units', 'C') === 'F';
    const t = (c: number) => `${Math.round(f ? c * 1.8 + 32 : c)}${f ? 'F' : 'C'}`;
    let y = a.y;
    buf.text(a.x, y++, clip(w.city.toUpperCase(), a.w), ctx.accent);
    const icon = WEATHER_ICONS[w.icon];
    if (a.h >= 9 && a.w >= 12) {
      icon.forEach((l, i) => buf.text(a.x + Math.floor((a.w - l.length) / 2), y + i, l, ctx.color));
      y += icon.length;
    }
    const rows = [
      `${t(w.tempC)}  ${w.description}`,
      `Feels ${t(w.feelsC)}  Hum ${Math.round(w.humidity)}%`,
      `Wind ${Math.round(w.windKph)} km/h`,
      w.hiC !== null && w.loC !== null ? `High ${t(w.hiC)}  Low ${t(w.loC)}` : ''
    ];
    for (const r of rows) {
      if (!r || y >= a.y + a.h) continue;
      buf.text(a.x, y++, clip(r, a.w), ctx.color);
    }
  }
};

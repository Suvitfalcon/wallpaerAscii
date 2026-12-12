import type { WeatherData } from '../../shared/types/system';

type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** WMO weather interpretation codes -> short text and icon. */
export function describeWeatherCode(code: number): { description: string; icon: WeatherData['icon'] } {
  if (code === 0) return { description: 'Clear sky', icon: 'sun' };
  if (code === 1 || code === 2) return { description: code === 1 ? 'Mainly clear' : 'Partly cloudy', icon: 'partly' };
  if (code === 3) return { description: 'Overcast', icon: 'cloud' };
  if (code === 45 || code === 48) return { description: 'Fog', icon: 'fog' };
  if (code >= 51 && code <= 57) return { description: 'Drizzle', icon: 'rain' };
  if (code >= 61 && code <= 67) return { description: 'Rain', icon: 'rain' };
  if (code >= 71 && code <= 77) return { description: 'Snow', icon: 'snow' };
  if (code >= 80 && code <= 82) return { description: 'Rain showers', icon: 'rain' };
  if (code === 85 || code === 86) return { description: 'Snow showers', icon: 'snow' };
  if (code >= 95) return { description: 'Thunderstorm', icon: 'storm' };
  return { description: 'Unknown', icon: 'cloud' };
}

export function parseGeocode(json: unknown): { name: string; lat: number; lon: number } | null {
  const r = (json as { results?: { name?: string; latitude?: number; longitude?: number; country_code?: string }[] })?.results?.[0];
  if (!r || typeof r.latitude !== 'number' || typeof r.longitude !== 'number') return null;
  return { name: `${r.name ?? 'Unknown'}${r.country_code ? `, ${r.country_code}` : ''}`, lat: r.latitude, lon: r.longitude };
}

export function parseForecast(json: unknown, city: string, now: number): WeatherData | null {
  const j = json as {
    current?: { temperature_2m?: number; apparent_temperature?: number; relative_humidity_2m?: number; weather_code?: number; wind_speed_10m?: number };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
  };
  const c = j?.current;
  if (!c || typeof c.temperature_2m !== 'number') return null;
  const code = c.weather_code ?? 0;
  const { description, icon } = describeWeatherCode(code);
  return {
    city,
    tempC: c.temperature_2m,
    feelsC: c.apparent_temperature ?? c.temperature_2m,
    humidity: c.relative_humidity_2m ?? 0,
    windKph: c.wind_speed_10m ?? 0,
    code,
    description,
    icon,
    hiC: j.daily?.temperature_2m_max?.[0] ?? null,
    loC: j.daily?.temperature_2m_min?.[0] ?? null,
    updatedAt: now
  };
}

export class WeatherService {
  private cache = new Map<string, WeatherData>();
  private inflight = new Set<string>();
  private lastTry = new Map<string, number>();

  constructor(private readonly fetcher: Fetcher, private readonly ttlMs = 10 * 60 * 1000, private readonly retryMs = 60 * 1000) {}

  snapshot(): Record<string, WeatherData> {
    return Object.fromEntries(this.cache);
  }

  /** Refreshes any city whose cached data is stale. Never throws. */
  async ensure(cities: string[], now = Date.now()): Promise<void> {
    await Promise.all(cities.map((c) => this.refresh(c, now)));
  }

  private async refresh(city: string, now: number): Promise<void> {
    const key = city.trim().toLowerCase();
    if (!key || this.inflight.has(key)) return;
    const cached = this.cache.get(key);
    if (cached && !cached.error && now - cached.updatedAt < this.ttlMs) return;
    if (now - (this.lastTry.get(key) ?? 0) < this.retryMs) return;
    this.lastTry.set(key, now);
    this.inflight.add(key);
    try {
      const g = await this.fetcher(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`);
      if (!g.ok) throw new Error(`Geocoding failed (${g.status})`);
      const place = parseGeocode(await g.json());
      if (!place) throw new Error('City not found');
      const f = await this.fetcher(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}` +
          '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
          '&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto'
      );
      if (!f.ok) throw new Error(`Forecast failed (${f.status})`);
      const data = parseForecast(await f.json(), place.name, now);
      if (!data) throw new Error('Unexpected forecast response');
      this.cache.set(key, data);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const old = this.cache.get(key);
      this.cache.set(key, old ? { ...old, error: message } : ({ city, error: message, description: '', icon: 'cloud', code: 0, tempC: 0, feelsC: 0, humidity: 0, windKph: 0, hiC: null, loC: null, updatedAt: 0 }));
    } finally {
      this.inflight.delete(key);
    }
  }
}

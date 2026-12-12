import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { SdkFetchResult } from '@shared/types/system';
import type { CustomWidgetRepository } from './repositories';

const NAME = /^[\w][\w.\- ]{0,63}$/;
const MAX_FILE = 256 * 1024;
const MAX_FILES = 100;
const MAX_RESPONSE = 1024 * 1024;

/** True for hosts a sandboxed widget must never reach (loopback, private ranges, link-local, local names). */
export function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !net.isIP(h)) return true;
  if (net.isIPv4(h)) {
    const [a, b] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(h)) return h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:');
  return false;
}

export class SdkServices {
  constructor(
    private readonly custom: CustomWidgetRepository,
    private readonly dataDir: string,
    private readonly fetcher: (url: string, init: { signal: AbortSignal; redirect: 'manual' }) => Promise<{ status: number; headers: { get(n: string): string | null }; text(): Promise<string> }>
  ) {}

  private requirePermission(id: unknown, perm: 'network' | 'filesystem'): number {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('Invalid widget id');
    const w = this.custom.get(id);
    if (!w || w.kind !== 'code') throw new Error('Unknown widget');
    if (!w.permissions.includes(perm)) throw new Error(`This widget does not have the "${perm}" permission`);
    return id;
  }

  async fetch(widgetId: unknown, url: unknown): Promise<SdkFetchResult> {
    try {
      this.requirePermission(widgetId, 'network');
      if (typeof url !== 'string' || url.length > 2000) throw new Error('Invalid URL');
      let target = new URL(url);
      for (let hop = 0; hop < 4; hop++) {
        if (target.protocol !== 'https:') throw new Error('Only https:// addresses are allowed');
        if (isBlockedHost(target.hostname)) throw new Error('That address is not allowed');
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        try {
          const res = await this.fetcher(target.toString(), { signal: ctrl.signal, redirect: 'manual' });
          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (!loc) throw new Error('Bad redirect');
            target = new URL(loc, target);
            continue;
          }
          const text = (await res.text()).slice(0, MAX_RESPONSE);
          return { ok: true, status: res.status, text };
        } finally {
          clearTimeout(timer);
        }
      }
      throw new Error('Too many redirects');
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private dir(id: number): string {
    const d = path.join(this.dataDir, String(id));
    fs.mkdirSync(d, { recursive: true });
    return d;
  }

  private file(id: number, name: unknown): string {
    if (typeof name !== 'string' || !NAME.test(name)) throw new Error('File names may use letters, digits, space, . _ - (max 64)');
    const full = path.join(this.dir(id), name);
    if (path.dirname(full) !== this.dir(id)) throw new Error('Invalid file name');
    return full;
  }

  fsRead(widgetId: unknown, name: unknown): string | null {
    const id = this.requirePermission(widgetId, 'filesystem');
    const f = this.file(id, name);
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
  }

  fsWrite(widgetId: unknown, name: unknown, data: unknown): boolean {
    const id = this.requirePermission(widgetId, 'filesystem');
    if (typeof data !== 'string' || Buffer.byteLength(data) > MAX_FILE) throw new Error('File data is too large (256 KB max)');
    const f = this.file(id, name);
    if (!fs.existsSync(f) && fs.readdirSync(this.dir(id)).length >= MAX_FILES) throw new Error('Too many files');
    fs.writeFileSync(f, data, 'utf8');
    return true;
  }

  fsList(widgetId: unknown): string[] {
    const id = this.requirePermission(widgetId, 'filesystem');
    return fs.readdirSync(this.dir(id)).slice(0, MAX_FILES);
  }
}

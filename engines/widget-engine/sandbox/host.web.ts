import { transform } from 'sucrase';
import type { SystemData } from '../../../shared/types/system';
import type { CustomWidgetDef, WidgetStyle } from '../../../shared/types/widgets';
import { buildSandboxHtml, buildWorkerSource, USER_CODE_FIRST_LINE } from './prelude';
import type { TextBuffer } from '../text-buffer';

export interface SandboxBridge {
  fetch(widgetId: number, url: string): Promise<unknown>;
  fsRead(widgetId: number, name: string): Promise<string | null>;
  fsWrite(widgetId: number, name: string, data: string): Promise<boolean>;
  fsList(widgetId: number): Promise<string[]>;
}

export interface ConsoleEntry {
  at: number;
  level: 'log' | 'warn' | 'error' | 'info';
  text: string;
}

export interface SandboxStatus {
  state: 'starting' | 'running' | 'error' | 'stopped';
  name: string;
  error?: string;
  lastFrameMs: number;
  frames: number;
  schema: Record<string, unknown>;
}

const FRAME_TIMEOUT_MS = 3000;
const MAX_CONSOLE = 200;

/** Compiles the author's source (TypeScript is stripped with sucrase). Throws a readable error on syntax problems. */
export function compileWidgetSource(def: Pick<CustomWidgetDef, 'definition' | 'language'>): string {
  if (def.language === 'ts') {
    try {
      return transform(def.definition, { transforms: ['typescript'] }).code;
    } catch (e) {
      throw new Error(`TypeScript error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return def.definition;
}

/**
 * Runs one custom widget in a sandboxed iframe + worker and copies its frames into a TextBuffer.
 * The iframe has an opaque origin and a CSP that blocks all network access; a watchdog removes it if it stops responding.
 */
export class SandboxedWidget {
  private iframe: HTMLIFrameElement | null = null;
  private seq = 0;
  private awaitingSince = 0;
  private disposed = false;
  private booted = false;
  private workerSource = '';
  readonly console: ConsoleEntry[] = [];
  status: SandboxStatus = { state: 'starting', name: '', lastFrameMs: 0, frames: 0, schema: {} };
  onChange: (() => void) | null = null;

  constructor(
    readonly widgetId: number,
    private readonly source: string,
    private readonly permissions: string[],
    private readonly bridge: SandboxBridge,
    private readonly target: TextBuffer
  ) {
    this.mount();
  }

  private mount(): void {
    let userJs: string;
    try {
      userJs = this.source;
    } catch (e) {
      this.fail(e instanceof Error ? e.message : String(e));
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
    iframe.srcdoc = buildSandboxHtml();
    this.workerSource = buildWorkerSource(userJs);
    window.addEventListener('message', this.onMessage);
    document.body.appendChild(iframe);
    this.iframe = iframe;
  }

  private log(level: ConsoleEntry['level'], text: string): void {
    this.console.push({ at: Date.now(), level, text: text.slice(0, 2000) });
    if (this.console.length > MAX_CONSOLE) this.console.shift();
    this.onChange?.();
  }

  private fail(message: string): void {
    this.status = { ...this.status, state: 'error', error: message };
    this.log('error', message);
    this.teardownFrame();
  }

  private onMessage = (e: MessageEvent): void => {
    if (!this.iframe || e.source !== this.iframe.contentWindow) return;
    const m = e.data as Record<string, unknown> | null;
    if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
    switch (m.type) {
      case 'booted':
        if (!this.booted) {
          this.booted = true;
          this.iframe.contentWindow?.postMessage({ type: 'boot', src: this.workerSource }, '*');
        }
        break;
      case 'ready':
        this.status = { ...this.status, state: 'running', name: String(m.name ?? '').slice(0, 60), schema: (m.schema as Record<string, unknown>) ?? {} };
        this.onChange?.();
        break;
      case 'frame':
        this.applyFrame(m);
        break;
      case 'log':
        this.log(m.level === 'warn' || m.level === 'error' ? m.level : 'log', String(m.text ?? ''));
        break;
      case 'error': {
        const line = typeof m.line === 'number' ? ` (line ${Math.max(1, m.line - USER_CODE_FIRST_LINE + 1)})` : '';
        this.status = { ...this.status, state: 'error', error: `${String(m.message ?? 'Error')}${line}` };
        this.log('error', `${String(m.message ?? 'Error')}${line}${m.stack ? `\n${String(m.stack).split('\n').slice(0, 3).join('\n')}` : ''}`);
        break;
      }
      case 'timing':
        this.status.lastFrameMs = Number(m.ms) || 0;
        break;
      case 'req':
        void this.handleRequest(m);
        break;
      default:
        break;
    }
  };

  private applyFrame(m: Record<string, unknown>): void {
    this.awaitingSince = 0;
    if (m.seq !== this.seq) return;
    const { cols, rows, chars, fg, bg } = m as { cols: number; rows: number; chars: unknown; fg: unknown; bg: unknown };
    const t = this.target;
    if (cols !== t.cols || rows !== t.rows) return;
    if (!(chars instanceof Uint8Array) || !(fg instanceof Uint32Array) || !(bg instanceof Int32Array)) return;
    const n = cols * rows;
    if (chars.length !== n || fg.length !== n || bg.length !== n) return;
    for (let i = 0; i < n; i++) if (chars[i] > 94) chars[i] = 31;
    t.idx.set(chars);
    t.fg.set(fg);
    t.bg.set(bg);
    t.touch();
    this.status.frames++;
    this.onChange?.();
  }

  private async handleRequest(m: Record<string, unknown>): Promise<void> {
    const id = m.id;
    const args = Array.isArray(m.args) ? m.args : [];
    const reply = (result: unknown, error?: string) => this.iframe?.contentWindow?.postMessage({ type: 'resp', id, result, error }, '*');
    try {
      let result: unknown;
      switch (m.op) {
        case 'fetch': {
          if (!this.permissions.includes('network')) throw new Error('This widget has no network permission');
          result = await this.bridge.fetch(this.widgetId, String(args[0]));
          break;
        }
        case 'fsRead':
          if (!this.permissions.includes('filesystem')) throw new Error('This widget has no filesystem permission');
          result = await this.bridge.fsRead(this.widgetId, String(args[0]));
          break;
        case 'fsWrite':
          if (!this.permissions.includes('filesystem')) throw new Error('This widget has no filesystem permission');
          result = await this.bridge.fsWrite(this.widgetId, String(args[0]), String(args[1]));
          break;
        case 'fsList':
          if (!this.permissions.includes('filesystem')) throw new Error('This widget has no filesystem permission');
          result = await this.bridge.fsList(this.widgetId);
          break;
        default:
          throw new Error('Unknown request');
      }
      reply(result);
    } catch (e) {
      reply(undefined, e instanceof Error ? e.message : String(e));
    }
  }

  /** Asks the widget to draw a new frame. Skipped while a previous request is still outstanding. */
  tick(input: { cols: number; rows: number; config: Record<string, unknown>; data: SystemData; style: WidgetStyle; now: number }): void {
    if (this.disposed || !this.iframe || this.status.state === 'error') return;
    const now = performance.now();
    if (this.awaitingSince) {
      if (now - this.awaitingSince > FRAME_TIMEOUT_MS) this.fail('The widget stopped responding and was stopped (an infinite loop or a very slow update).');
      return;
    }
    if (!this.booted) return;
    this.awaitingSince = now;
    this.seq++;
    this.iframe.contentWindow?.postMessage({ type: 'tick', seq: this.seq, ...input }, '*');
  }

  event(event: Record<string, unknown>): void {
    this.iframe?.contentWindow?.postMessage({ type: 'event', event }, '*');
  }

  private teardownFrame(): void {
    window.removeEventListener('message', this.onMessage);
    this.iframe?.remove();
    this.iframe = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.iframe?.contentWindow?.postMessage({ type: 'destroy' }, '*');
    this.teardownFrame();
    this.status = { ...this.status, state: 'stopped' };
  }
}

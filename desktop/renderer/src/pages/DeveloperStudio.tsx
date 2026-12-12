import { useEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, Play, Plus, Save, Square, Trash2 } from 'lucide-react';
import type { CustomWidgetDef, WidgetPermission } from '@shared/types/widgets';
import { DEFAULT_WIDGET_STYLE } from '@shared/utils/widget-validate';
import { compileWidgetSource, SandboxedWidget, type ConsoleEntry } from '../../../../engines/widget-engine/sandbox/host.web';
import { TextBuffer } from '../../../../engines/widget-engine/text-buffer';
import { BufferCanvas } from '../components/BufferCanvas';
import { Button, Notice, PageHeader, Panel, Segmented, TextField, Toggle } from '../components/ui';
import { useRenderStore } from '../stores/renderStore';

const TEMPLATES: { name: string; language: 'js' | 'ts'; permissions: WidgetPermission[]; code: string }[] = [
  {
    name: 'Hello clock', language: 'js', permissions: [],
    code: `widget({
  name: 'Hello clock',
  update(ctx) {
    const a = ctx.frame('HELLO');
    const t = new Date(ctx.data.time);
    ctx.center(a.y + 1, t.toLocaleTimeString(), ctx.accent);
    ctx.center(a.y + 3, t.toDateString(), ctx.color);
  }
});`
  },
  {
    name: 'CPU history (TypeScript)', language: 'ts', permissions: [],
    code: `interface Ctx { cols: number; rows: number; data: { cpu: { usage: number; history: number[] } }; [k: string]: any }

widget({
  name: 'CPU history',
  update(ctx: Ctx) {
    const a = ctx.frame('CPU');
    const usage: number = ctx.data.cpu.usage;
    ctx.text(a.x, a.y, 'Usage ' + usage.toFixed(0) + '%', ctx.accent);
    ctx.bar(a.x, a.y + 1, a.w, usage / 100, ctx.style.fill, ctx.color);
    for (let r = 0; r < Math.min(4, a.h - 3); r++) ctx.spark(a.x, a.y + 3 + r, a.w, ctx.data.cpu.history, 100, ctx.color);
  }
});`
  },
  {
    name: 'Web status (network)', language: 'js', permissions: ['network'],
    code: `// Needs the "network" permission. Only https URLs on public hosts are allowed.
let status = 'checking…';
let lastCheck = 0;

widget({
  name: 'Web status',
  async update(ctx) {
    if (ctx.now - lastCheck > 60000) {
      lastCheck = ctx.now;
      try {
        const r = await ctx.fetch('https://api.github.com/zen');
        status = r.ok ? r.text.slice(0, ctx.cols - 4) : 'error ' + (r.error || r.status);
      } catch (e) { status = String(e.message || e); }
    }
    const a = ctx.frame('GITHUB ZEN');
    ctx.text(a.x, a.y, status, ctx.color);
  }
});`
  },
  {
    name: 'Notes (filesystem)', language: 'js', permissions: ['filesystem'],
    code: `// Needs the "filesystem" permission. Files live in this widget's private data folder.
let launches = null;

widget({
  name: 'Launch counter',
  async init(ctx) {
    const old = await ctx.fs.read('launches.txt');
    launches = (parseInt(old || '0', 10) || 0) + 1;
    await ctx.fs.write('launches.txt', String(launches));
    ctx.log('launch #' + launches);
  },
  update(ctx) {
    const a = ctx.frame('COUNTER');
    ctx.text(a.x, a.y, 'Loaded ' + launches + ' time(s)', ctx.accent);
  }
});`
  }
];

const DOCS = `widget({ name, init?(ctx), update(ctx), onEvent?(ctx, ev), destroy?(ctx) })

ctx.cols, ctx.rows      grid size (characters)
ctx.data                live system data: cpu, ram, gpu, net, storage, battery, audio, weather, host, time
ctx.config, ctx.style   widget settings / style (color, accent, border, fill)
ctx.now                 current time (ms)
ctx.color/accent/dim    packed colours (0xRRGGBB)

Drawing (ASCII 32–126 only):
ctx.put(x,y,ch,color?,bg?)      ctx.text(x,y,str,color?)       ctx.textRight(xRight,y,str)
ctx.center(y,str,color?)        ctx.hline / ctx.vline          ctx.fill(x,y,w,h,ch)
ctx.box(x,y,w,h,style)          ctx.bar(x,y,w,frac,'#-')       ctx.spark(x,y,w,values,max)
ctx.frame(title) -> {x,y,w,h}   draws the standard border + title, returns the inner area
ctx.rgb(r,g,b)                  ctx.clear()

Permissioned:
await ctx.fetch(url)            https only, public hosts, 1 MB     (needs "network")
await ctx.fs.read/write/list    private folder for this widget      (needs "filesystem")

console.log/warn/error go to the console below. The widget runs in a sandboxed worker with no direct
network or file access; a 3-second watchdog stops widgets that hang.`;

export function DeveloperStudio() {
  const state = useRenderStore((s) => s.state)!;
  const system = useRenderStore((s) => s.system);
  const setError = useRenderStore((s) => s.setError);
  const setNotice = useRenderStore((s) => s.setNotice);
  const create = useRenderStore((s) => s.createWidget);
  const defs = state.customWidgets.filter((c) => c.kind === 'code');

  const [id, setId] = useState<number | undefined>(undefined);
  const [name, setName] = useState('My widget');
  const [language, setLanguage] = useState<'js' | 'ts'>('js');
  const [code, setCode] = useState(TEMPLATES[0].code);
  const [perms, setPerms] = useState<WidgetPermission[]>([]);
  const [logs, setLogs] = useState<ConsoleEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('stopped');
  const [showDocs, setShowDocs] = useState(false);
  const buffer = useMemo(() => new TextBuffer(40, 14), []);
  const sandbox = useRef<SandboxedWidget | null>(null);
  const sysRef = useRef(system);
  sysRef.current = system;

  const stop = () => { sandbox.current?.dispose(); sandbox.current = null; setRunning(false); setStatusText('stopped'); };
  useEffect(() => stop, []);

  const run = () => {
    stop();
    setLogs([]);
    setCompileError(null);
    let src: string;
    try { src = compileWidgetSource({ definition: code, language }); } catch (e) { setCompileError(e instanceof Error ? e.message : String(e)); return; }
    buffer.clear(0x00ff66);
    const saved = defs.find((d) => d.id === id);
    const granted = saved ? saved.permissions : [];
    const sb = new SandboxedWidget(
      id ?? 0, src, granted,
      { fetch: (i, u) => window.asciiLive.sdk.fetch(i, u), fsRead: (i, n) => window.asciiLive.sdk.fsRead(i, n), fsWrite: (i, n, d) => window.asciiLive.sdk.fsWrite(i, n, d), fsList: (i) => window.asciiLive.sdk.fsList(i) },
      buffer
    );
    sb.onChange = () => { setLogs([...sb.console]); setStatusText(sb.status.state === 'error' ? `error: ${sb.status.error}` : `${sb.status.state} · ${sb.status.frames} frames · ${sb.status.lastFrameMs} ms`); };
    sandbox.current = sb;
    setRunning(true);
  };

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      sandbox.current?.tick({ cols: buffer.cols, rows: buffer.rows, config: {}, data: { ...sysRef.current, time: Date.now() }, style: DEFAULT_WIDGET_STYLE, now: Date.now() });
    }, 500);
    return () => clearInterval(t);
  }, [running, buffer]);

  const load = (d: CustomWidgetDef) => { stop(); setId(d.id); setName(d.name); setLanguage(d.language); setCode(d.definition); setPerms(d.permissions); setLogs([]); setCompileError(null); };
  const fresh = (t = TEMPLATES[0]) => { stop(); setId(undefined); setName(t.name); setLanguage(t.language); setCode(t.code); setPerms(t.permissions); setLogs([]); setCompileError(null); };

  const save = async () => {
    try {
      compileWidgetSource({ definition: code, language });
    } catch (e) { setCompileError(e instanceof Error ? e.message : String(e)); return; }
    try {
      const list = await window.asciiLive.custom.save({ id, name: name.trim() || 'My widget', kind: 'code', definition: code, language, permissions: perms });
      const mine = id ? list.find((x) => x.id === id) : list.filter((x) => x.kind === 'code' && x.name === (name.trim() || 'My widget')).sort((a, b) => b.id - a.id)[0];
      if (mine) setId(mine.id);
      setNotice('Saved. Running widgets on your wallpaper reload automatically.');
    } catch (e) { setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)); }
  };

  const togglePerm = (p: WidgetPermission, on: boolean) => setPerms((cur) => (on ? [...new Set([...cur, p])] : cur.filter((x) => x !== p)));
  const savedPerms = defs.find((d) => d.id === id)?.permissions ?? [];
  const permsDirty = id !== undefined && (savedPerms.length !== perms.length || perms.some((p) => !savedPerms.includes(p)));

  return (
    <div>
      <PageHeader title="Developer Studio" subtitle="Write JavaScript or TypeScript widgets that run in a sandbox." right={<Button onClick={() => setShowDocs((s) => !s)}>{showDocs ? 'Hide' : 'Show'} SDK reference</Button>} />
      {showDocs && <Panel title="SDK reference" className="mb-6"><pre className="select-text overflow-x-auto text-[12px] leading-5 text-muted">{DOCS}</pre></Panel>}
      <div className="grid grid-cols-[240px_1fr_380px] gap-6">
        <div className="flex flex-col gap-4">
          <Panel title="Your widgets" action={<button className="text-accent" aria-label="New widget" onClick={() => fresh()}><FilePlus2 size={14} /></button>}>
            {defs.length === 0 && <div className="text-[12px] text-muted">None saved yet.</div>}
            {defs.map((d) => (
              <div key={d.id} className={`mb-1 flex items-center justify-between rounded border px-2 py-1.5 ${d.id === id ? 'border-accent' : 'border-line'}`}>
                <button className="truncate text-left text-white" onClick={() => load(d)}>{d.name}</button>
                <button className="text-muted hover:text-red-400" aria-label={`Delete ${d.name}`} onClick={() => void window.asciiLive.custom.remove(d.id).then(() => id === d.id && fresh())}><Trash2 size={12} /></button>
              </div>
            ))}
          </Panel>
          <Panel title="Templates">
            {TEMPLATES.map((t) => <button key={t.name} onClick={() => fresh(t)} className="mb-1 block w-full rounded border border-line px-2 py-1.5 text-left text-white hover:border-accent">{t.name}</button>)}
          </Panel>
        </div>

        <Panel title="Code">
          <div className="mb-2 flex items-end gap-3">
            <div className="flex-1"><TextField label="Name" value={name} onChange={setName} maxLength={40} /></div>
            <Segmented value={language} onChange={setLanguage} options={[{ value: 'js', label: 'JavaScript' }, { value: 'ts', label: 'TypeScript' }]} />
          </div>
          <textarea
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                const t = e.currentTarget, s = t.selectionStart;
                setCode(code.slice(0, s) + '  ' + code.slice(t.selectionEnd));
                requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; });
              }
            }}
            className="al-input h-[420px] w-full whitespace-pre font-mono text-[12px] leading-5"
            aria-label="Widget source code"
          />
          {compileError && <div className="mt-2"><Notice tone="warn">{compileError}</Notice></div>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" onClick={run}><Play size={12} /> Run in sandbox</Button>
            <Button onClick={stop} disabled={!running}><Square size={12} /> Stop</Button>
            <Button onClick={() => void save()}><Save size={12} /> Save</Button>
            <Button disabled={id === undefined} title={id === undefined ? 'Save first' : undefined} onClick={() => id !== undefined && void create({ type: 'code', name, config: { customWidgetId: id } }).then(() => setNotice('Added to your wallpaper'))}><Plus size={12} /> Add to wallpaper</Button>
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Preview"><BufferCanvas cols={40} rows={14} buffer={buffer} intervalMs={250} /><div className="mt-2 break-words text-[11px] text-muted">{statusText}</div></Panel>
          <Panel title="Permissions">
            <Toggle checked={perms.includes('network')} onChange={(v) => togglePerm('network', v)} label="Network" description="https requests to public hosts only (no localhost or private networks)." />
            <Toggle checked={perms.includes('filesystem')} onChange={(v) => togglePerm('filesystem', v)} label="Files" description="A private folder for this widget only. No access to the rest of your disk." />
            {permsDirty && <Notice tone="warn">Permission changes apply after you save.</Notice>}
            {id === undefined && perms.length > 0 && <Notice>Save the widget before testing network or file access.</Notice>}
          </Panel>
          <Panel title="Console" action={<button className="text-[11px] text-muted hover:text-white" onClick={() => setLogs([])}>clear</button>}>
            <div className="h-40 overflow-y-auto rounded border border-line bg-black p-2 font-mono text-[11px]">
              {logs.length === 0 && <span className="text-muted">No output.</span>}
              {logs.map((l, i) => <div key={i} className={`select-text whitespace-pre-wrap ${l.level === 'error' ? 'text-red-400' : l.level === 'warn' ? 'text-amber-300' : 'text-white'}`}>{new Date(l.at).toLocaleTimeString()} {l.text}</div>)}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

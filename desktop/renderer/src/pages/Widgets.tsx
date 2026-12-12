import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import type { PanelRow } from '@shared/types/widgets';
import { GALLERY_TYPES, WIDGET_REGISTRY, defaultConfig } from '../../../../engines/widget-engine/registry';
import { listDataSources } from '../../../../engines/widget-engine/data-sources';
import { BufferCanvas } from '../components/BufferCanvas';
import { MonitorSelect } from '../components/MonitorSelect';
import { WidgetInspectorPanel, EditorStage } from '../components/WidgetEditor';
import { drawWidget } from '../components/widgetPreview';
import { Button, Notice, PageHeader, Panel, Segmented, SelectField, TextField } from '../components/ui';
import { useRenderStore } from '../stores/renderStore';

type Tab = 'layout' | 'gallery' | 'builder';

function Gallery() {
  const system = useRenderStore((s) => s.system);
  const create = useRenderStore((s) => s.createWidget);
  const setNotice = useRenderStore((s) => s.setNotice);
  const selectWidget = useRenderStore((s) => s.selectWidget);
  return (
    <div className="grid grid-cols-3 gap-4">
      {GALLERY_TYPES.map((t) => {
        const def = WIDGET_REGISTRY[t];
        const cols = 34, rows = 12;
        return (
          <Panel key={t} title={def.label}>
            <BufferCanvas cols={cols} rows={rows} intervalMs={Math.max(500, def.defaultRefreshMs)} render={(buf) => drawWidget(t, buf, defaultConfig(t), { ...system, time: Date.now() })} />
            <div className="mt-2 min-h-8 text-[11px] text-muted">{def.description}</div>
            <div className="mt-3">
              <Button variant="primary" onClick={() => { void create({ type: t, config: defaultConfig(t), refreshMs: def.defaultRefreshMs, layout: { w: def.defaultSize.w, h: def.defaultSize.h } }).then(() => { setNotice(`${def.label} added to your wallpaper`); selectWidget(useRenderStore.getState().selectedWidget); }); }}><Plus size={12} /> Add to wallpaper</Button>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}

function Builder() {
  const system = useRenderStore((s) => s.system);
  const create = useRenderStore((s) => s.createWidget);
  const setNotice = useRenderStore((s) => s.setNotice);
  const setError = useRenderStore((s) => s.setError);
  const sources = useMemo(() => listDataSources(system), [system.storage.drives.length]);
  const [title, setTitle] = useState('MY PANEL');
  const [rows, setRows] = useState<PanelRow[]>([
    { label: 'CPU', source: 'cpu.usage', display: 'bar' },
    { label: 'RAM', source: 'ram.usage', display: 'bar' },
    { label: 'Down', source: 'net.down', display: 'spark' }
  ]);
  const [saveName, setSaveName] = useState('');
  const config = { title, rows };
  const move = (i: number, d: number) => setRows((r) => { const n = [...r]; const j = i + d; if (j < 0 || j >= n.length) return r; [n[i], n[j]] = [n[j], n[i]]; return n; });

  return (
    <div className="grid grid-cols-[1fr_380px] gap-6">
      <Panel title="Panel rows">
        <TextField label="Title" value={title} onChange={setTitle} maxLength={30} />
        {rows.map((r, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_1.4fr_110px_auto] items-end gap-2">
            <TextField label={i === 0 ? 'Label' : undefined} value={r.label} maxLength={16} onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, label: v } : y)))} />
            <SelectField label={i === 0 ? 'Data source' : undefined} value={r.source} onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, source: v } : y)))} options={sources.map((s) => ({ value: s.id, label: `${s.group} · ${s.label}` }))} />
            <SelectField label={i === 0 ? 'Show as' : undefined} value={r.display} onChange={(v) => setRows((x) => x.map((y, j) => (j === i ? { ...y, display: v } : y)))} options={[{ value: 'value', label: 'Value' }, { value: 'bar', label: 'Bar' }, { value: 'spark', label: 'Sparkline' }]} />
            <div className="flex gap-1 pb-1.5">
              <button className="text-muted hover:text-white" aria-label="Move up" onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
              <button className="text-muted hover:text-white" aria-label="Move down" onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
              <button className="text-muted hover:text-red-400" aria-label="Remove row" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
            </div>
          </div>
        ))}
        {rows.length < 24 && <Button onClick={() => setRows((r) => [...r, { label: 'Row', source: sources[0]?.id ?? 'cpu.usage', display: 'value' }])}><Plus size={12} /> Add row</Button>}
      </Panel>

      <div className="flex flex-col gap-4">
        <Panel title="Live preview">
          <BufferCanvas cols={36} rows={Math.min(40, Math.max(8, rows.length * 2 + 5))} intervalMs={500} render={(buf) => drawWidget('panel', buf, config, { ...system, time: Date.now() })} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" disabled={rows.length === 0} onClick={() => void create({ type: 'panel', name: title || 'Custom Panel', config, layout: { w: 0.22, h: Math.min(0.6, 0.08 + rows.length * 0.05) } }).then(() => setNotice('Panel added to your wallpaper'))}><Plus size={12} /> Add to wallpaper</Button>
          </div>
        </Panel>
        <Panel title="Save as reusable widget">
          <TextField label="Name" value={saveName} onChange={setSaveName} maxLength={40} placeholder="My system panel" />
          <Button disabled={!saveName.trim() || rows.length === 0} onClick={() => window.asciiLive.custom.save({ name: saveName.trim(), kind: 'builder', definition: JSON.stringify(config), language: 'js', permissions: [] }).then(() => { setNotice(`Saved "${saveName.trim()}" to your custom widgets`); setSaveName(''); }).catch((e) => setError(String(e)))}><Save size={12} /> Save custom widget</Button>
          <div className="mt-2 text-[11px] text-muted">Saved widgets appear under “Your custom widgets” on the Gallery tab.</div>
        </Panel>
      </div>
    </div>
  );
}

function CustomList() {
  const state = useRenderStore((s) => s.state)!;
  const create = useRenderStore((s) => s.createWidget);
  const setNotice = useRenderStore((s) => s.setNotice);
  const [, force] = useState(0);
  const items = state.customWidgets;
  if (items.length === 0) return null;
  return (
    <Panel title="Your custom widgets" className="mt-6">
      <div className="grid grid-cols-3 gap-3">
        {items.map((c) => (
          <div key={c.id} className="rounded-md border border-line bg-surface p-3">
            <div className="truncate text-white">{c.name}</div>
            <div className="text-[11px] text-muted">{c.kind === 'builder' ? 'No-code panel' : `Code (${c.language.toUpperCase()}) · ${c.permissions.length ? c.permissions.join(', ') : 'no permissions'}`}</div>
            <div className="mt-2 flex gap-2">
              <Button variant="primary" onClick={() => void create(c.kind === 'builder' ? { type: 'panel', name: c.name, config: JSON.parse(c.definition) as Record<string, unknown> } : { type: 'code', name: c.name, config: { customWidgetId: c.id } }).then(() => setNotice(`${c.name} added`))}><Plus size={12} /> Add</Button>
              <Button variant="danger" onClick={() => void window.asciiLive.custom.remove(c.id).then(() => force((n) => n + 1))} title="Delete saved widget"><Trash2 size={12} /></Button>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function Widgets() {
  const [tab, setTab] = useState<Tab>('layout');
  const state = useRenderStore((s) => s.state)!;
  return (
    <div>
      <PageHeader title="Widgets" subtitle="Widgets are drawn on the wallpaper itself, in ASCII." right={<div className="flex items-center gap-3"><MonitorSelect /><Segmented value={tab} onChange={setTab} options={[{ value: 'layout', label: `On wallpaper (${state.widgets.length})` }, { value: 'gallery', label: 'Gallery' }, { value: 'builder', label: 'Builder' }]} /></div>} />
      {tab === 'layout' && (
        <div className="grid grid-cols-[1fr_340px] gap-6">
          <div>
            <Panel title="Layout editor">
              <div className="px-2 pb-4 pt-5"><EditorStage /></div>
              <div className="text-[11px] text-muted">Drag to move, use the corner handle to resize. Hold Shift for pixel-fine placement. Positions are stored per monitor as fractions of the screen, so they survive resolution changes.</div>
              {state.widgets.length === 0 && <div className="mt-3"><Notice>No widgets yet. Add some from the <button className="text-accent underline" onClick={() => setTab('gallery')}>Gallery</button>.</Notice></div>}
            </Panel>
          </div>
          <WidgetInspectorPanel />
        </div>
      )}
      {tab === 'gallery' && <><Gallery /><CustomList /></>}
      {tab === 'builder' && <Builder />}
    </div>
  );
}

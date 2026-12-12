import { useRef } from 'react';
import { ArrowDownToLine, ArrowUpToLine, Copy, Eye, EyeOff, Lock, Trash2, Unlock } from 'lucide-react';
import type { BorderStyle, WidgetInstance, WidgetLayout } from '@shared/types/widgets';
import { WIDGET_REGISTRY } from '../../../../engines/widget-engine/registry';
import { useCurrentDisplay, useRenderStore } from '../stores/renderStore';
import { AsciiStage } from './AsciiStage';
import { Button, ColorField, Notice, Panel, SelectField, Slider, TextField, Toggle } from './ui';
import { WidgetFields } from './WidgetFields';

type Handle = 'move' | 'resize';

function Overlay({ w, monitorId, selected }: { w: WidgetInstance; monitorId: string; selected: boolean }) {
  const select = useRenderStore((s) => s.selectWidget);
  const setLocal = useRenderStore((s) => s.setLayoutLocal);
  const commit = useRenderStore((s) => s.commitLayout);
  const layout = w.layouts[monitorId];
  const drag = useRef<{ mode: Handle; startX: number; startY: number; start: WidgetLayout; bw: number; bh: number } | null>(null);
  if (!layout) return null;

  const begin = (e: React.PointerEvent, mode: Handle) => {
    e.stopPropagation();
    select(w.id);
    if (w.locked) return;
    const parent = (e.currentTarget as HTMLElement).closest('[data-stage]')!.getBoundingClientRect();
    drag.current = { mode, startX: e.clientX, startY: e.clientY, start: layout, bw: parent.width, bh: parent.height };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.bw, dy = (e.clientY - d.startY) / d.bh;
    const snap = (v: number) => (e.shiftKey ? v : Math.round(v * 200) / 200);
    const next = d.mode === 'move'
      ? { ...d.start, x: snap(Math.min(1 - d.start.w * 0.2, Math.max(-d.start.w * 0.8, d.start.x + dx))), y: snap(Math.min(1 - d.start.h * 0.2, Math.max(-d.start.h * 0.8, d.start.y + dy))) }
      : { ...d.start, w: snap(Math.max(0.05, d.start.w + dx)), h: snap(Math.max(0.05, d.start.h + dy)) };
    setLocal(w.id, monitorId, next);
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    const cur = useRenderStore.getState().state?.widgets.find((x) => x.id === w.id)?.layouts[monitorId];
    if (cur) void commit(w.id, monitorId, cur);
  };

  return (
    <div
      onPointerDown={(e) => begin(e, 'move')}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      className={`absolute border ${selected ? 'border-accent bg-[var(--accent-soft)]' : 'border-white/30 hover:border-white/70'} ${w.visible ? '' : 'opacity-50 [border-style:dashed]'} ${w.locked ? 'cursor-not-allowed' : 'cursor-move'}`}
      style={{ left: `${layout.x * 100}%`, top: `${layout.y * 100}%`, width: `${layout.w * 100}%`, height: `${layout.h * 100}%`, zIndex: 10 + layout.z }}
      title={w.name}
    >
      <span className="absolute -top-4 left-0 whitespace-nowrap bg-black/80 px-1 text-[10px] text-white">{w.name}{w.locked ? ' 🔒' : ''}{!w.visible ? ' (hidden)' : ''}</span>
      {selected && !w.locked && <span onPointerDown={(e) => begin(e, 'resize')} onPointerMove={move} onPointerUp={end} className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-sm bg-accent" />}
    </div>
  );
}

export function EditorStage() {
  const display = useCurrentDisplay();
  const state = useRenderStore((s) => s.state)!;
  const selected = useRenderStore((s) => s.selectedWidget);
  const select = useRenderStore((s) => s.selectWidget);
  const monitorId = display?.id ?? 'primary';
  return (
    <div data-stage className="relative" onPointerDown={() => select(null)}>
      <AsciiStage mode="editor" monitorId={monitorId} aspect={display ? display.pxWidth / display.pxHeight : 16 / 9} referenceWidth={display?.width ?? 1920} className="!overflow-visible">
        {state.widgets.map((w) => <Overlay key={w.id} w={w} monitorId={monitorId} selected={selected === w.id} />)}
      </AsciiStage>
    </div>
  );
}

export function WidgetInspectorPanel() {
  const state = useRenderStore((s) => s.state)!;
  const id = useRenderStore((s) => s.selectedWidget);
  const display = useCurrentDisplay();
  const update = useRenderStore((s) => s.updateWidget);
  const commit = useRenderStore((s) => s.commitLayout);
  const dup = useRenderStore((s) => s.duplicateWidget);
  const remove = useRenderStore((s) => s.removeWidget);
  const w = state.widgets.find((x) => x.id === id);
  const monitorId = display?.id ?? 'primary';
  if (!w) return <Panel title="Widget settings"><Notice>Select a widget on the preview to move, resize and configure it.</Notice></Panel>;
  const def = WIDGET_REGISTRY[w.type];
  const layout = w.layouts[monitorId];
  const zs = state.widgets.map((x) => x.layouts[monitorId]?.z ?? 0);
  const setZ = (z: number) => layout && void commit(w.id, monitorId, { ...layout, z });

  return (
    <Panel title="Widget settings" className="sticky top-0">
      <TextField label="Name" value={w.name} maxLength={40} onChange={(v) => update(w.id, { name: v })} />
      <div className="mb-2 flex flex-wrap gap-2">
        <Button onClick={() => update(w.id, { visible: !w.visible })}>{w.visible ? <Eye size={12} /> : <EyeOff size={12} />} {w.visible ? 'Visible' : 'Hidden'}</Button>
        <Button onClick={() => update(w.id, { locked: !w.locked })}>{w.locked ? <Lock size={12} /> : <Unlock size={12} />} {w.locked ? 'Locked' : 'Unlocked'}</Button>
        <Button onClick={() => void dup(w.id)}><Copy size={12} /> Duplicate</Button>
        <Button variant="danger" onClick={() => void remove(w.id)}><Trash2 size={12} /> Delete</Button>
      </div>
      <Toggle checked={!!layout} onChange={(on) => void commit(w.id, monitorId, on ? { x: 0.05, y: 0.05, w: def.defaultSize.w, h: def.defaultSize.h, z: Math.max(0, ...zs) + 1 } : null)} label="Show on this monitor" description="Each monitor keeps its own position." />
      {layout && (
        <div className="mb-2 flex gap-2">
          <Button onClick={() => setZ(Math.max(0, ...zs) + 1)}><ArrowUpToLine size={12} /> Front</Button>
          <Button onClick={() => setZ(Math.min(0, ...zs) - 1)}><ArrowDownToLine size={12} /> Back</Button>
          <span className="self-center text-[11px] text-muted">layer {layout.z}</span>
        </div>
      )}
      <Slider label="Opacity" value={w.opacity} min={0.1} max={1} step={0.05} onChange={(v) => update(w.id, { opacity: v })} format={(v) => `${Math.round(v * 100)}%`} />
      <Slider label="Refresh rate" value={w.refreshMs} min={100} max={10000} step={100} onChange={(v) => update(w.id, { refreshMs: v })} format={(v) => `${(v / 1000).toFixed(1)} s`} />
      <div className="mt-3 border-t border-line pt-3 text-[11px] uppercase tracking-[0.18em] text-muted">Style</div>
      <SelectField label="Border" value={w.style.border} onChange={(v: BorderStyle) => update(w.id, { style: { border: v } })} options={['plain', 'double', 'dots', 'rounded', 'none'].map((b) => ({ value: b as BorderStyle, label: b }))} />
      <ColorField label="Text colour" value={w.style.color} onChange={(v) => update(w.id, { style: { color: v } })} />
      <ColorField label="Accent colour" value={w.style.accent} onChange={(v) => update(w.id, { style: { accent: v } })} />
      <Slider label="Character size" value={w.style.fontSize} min={8} max={40} onChange={(v) => update(w.id, { style: { fontSize: v } })} format={(v) => `${v}px`} />
      <SelectField label="Bar characters (fill + empty)" value={w.style.fill} onChange={(v) => update(w.id, { style: { fill: v } })} options={['#-', '=-', '*.', '@.', '|.', 'o.', '+-'].concat(['#-', '=-', '*.', '@.', '|.', 'o.', '+-'].includes(w.style.fill) ? [] : [w.style.fill]).map((f) => ({ value: f, label: `${f}   [${f[0].repeat(6)}${f[1].repeat(4)}]` }))} />
      {def.fields.length > 0 && (
        <>
          <div className="mt-3 border-t border-line pt-3 text-[11px] uppercase tracking-[0.18em] text-muted">{def.label} options</div>
          <WidgetFields fields={def.fields} config={w.config} onChange={(c) => update(w.id, { config: c })} />
        </>
      )}
      {w.type === 'code' && <Notice>This is a Developer Studio widget. Edit its code and permissions there.</Notice>}
    </Panel>
  );
}

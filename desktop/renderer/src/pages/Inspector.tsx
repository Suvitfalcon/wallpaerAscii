import { useEffect, useRef, useState } from 'react';
import type { CellInfo, StageController, StageStats } from '../engine/stage.web';
import type { DebugView } from '../../../../engines/ascii-engine/processor';
import { AsciiStage } from '../components/AsciiStage';
import { MonitorSelect } from '../components/MonitorSelect';
import { Button, Notice, PageHeader, Panel, Row, Segmented } from '../components/ui';
import { useCurrentDisplay, useRenderStore } from '../stores/renderStore';

export function Inspector() {
  const display = useCurrentDisplay();
  const state = useRenderStore((s) => s.state)!;
  const ctrl = useRef<StageController | null>(null);
  const [debug, setDebug] = useState<DebugView>('off');
  const [cell, setCell] = useState<CellInfo | null>(null);
  const [locked, setLocked] = useState(false);
  const [hist, setHist] = useState<number[]>([]);
  const [usage, setUsage] = useState<{ char: string; count: number }[]>([]);
  const [stats, setStats] = useState<StageStats | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => {
      const c = ctrl.current;
      if (!c) return;
      setHist(c.lumaHistogram(32));
      setUsage(c.charUsage());
    }, 500);
    return () => clearInterval(t);
  }, []);

  const onPointer = (e: React.PointerEvent<HTMLDivElement>, c: StageController) => {
    if (e.type === 'pointerdown') { const info = c.inspectAt(e.clientX, e.clientY); setCell(info); setLocked(!!info); return; }
    if (!locked) setCell(c.inspectAt(e.clientX, e.clientY));
  };

  const maxH = Math.max(1, ...hist);
  const maxU = Math.max(1, ...usage.map((u) => u.count));
  const aspect = display ? display.pxWidth / display.pxHeight : 16 / 9;

  return (
    <div>
      <PageHeader title="Character Inspector" subtitle="Hover or click any cell to see exactly why it became that character." right={<MonitorSelect />} />
      <div className="grid grid-cols-[1fr_340px] gap-6">
        <div className="flex flex-col gap-6">
          <Panel title="Stage" action={
            <Segmented value={debug} onChange={setDebug} options={[{ value: 'off', label: 'Normal' }, { value: 'luma', label: 'Brightness' }, { value: 'index', label: 'Ramp index' }]} />
          }>
            <AsciiStage mode="inspector" monitorId={display?.id ?? 'primary'} aspect={aspect} referenceWidth={display?.width ?? 1920} debug={debug} controllerRef={ctrl} onStats={setStats} onPointer={onPointer}>
              {cell && <div className="pointer-events-none absolute border border-white shadow-[0_0_8px_#fff]" style={{ left: cell.rect.x, top: cell.rect.y, width: cell.rect.w, height: cell.rect.h }} />}
            </AsciiStage>
            {!state.wallpaper && <div className="mt-3"><Notice>Select a wallpaper first to inspect its characters.</Notice></div>}
            <div className="mt-2 text-[11px] text-muted">{locked ? 'Selection locked — click another cell, or ' : 'Click to lock a cell. '}{locked && <button className="text-accent underline" onClick={() => setLocked(false)}>unlock</button>}{stats ? ` · ${stats.cols}×${stats.rows} cells` : ''}</div>
          </Panel>
          <Panel title="Brightness histogram (adjusted luminance)">
            <div className="flex h-24 items-end gap-0.5">{hist.map((v, i) => <div key={i} className="flex-1 bg-accent" style={{ height: `${(v / maxH) * 100}%`, opacity: 0.8 }} title={`${(i / hist.length).toFixed(2)}–${((i + 1) / hist.length).toFixed(2)}: ${v} cells`} />)}</div>
            <div className="mt-1 flex justify-between text-[10px] text-muted"><span>dark</span><span>bright</span></div>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Selected cell">
            {cell ? (
              <>
                <div className="mb-3 grid place-items-center rounded border border-line bg-black py-4 text-5xl" style={{ color: cell.color }}>{cell.char === ' ' ? '␠' : cell.char}</div>
                <Row k="Source" v={cell.kind === 'widget' ? `widget: ${cell.widgetName}` : 'wallpaper'} />
                <Row k="Character" v={`'${cell.char}'`} />
                <Row k="Decimal / Hex" v={`${cell.code} / ${cell.hex}`} />
                <Row k="Grid position" v={`col ${cell.col}, row ${cell.row} of ${cell.cols}×${cell.rows}`} />
                <Row k="Frame" v={String(cell.frame)} />
                <Row k="Colour" v={cell.color} />
                {cell.kind === 'wallpaper' && (
                  <>
                    <Row k="Source brightness" v={cell.rawLuma === null ? '—' : cell.rawLuma.toFixed(3)} />
                    <Row k="After tone adjust" v={cell.adjLuma === null ? '—' : cell.adjLuma.toFixed(3)} />
                    <Row k="Ramp position" v={cell.rampPos === null ? '—' : `${cell.rampPos + 1} of ${cell.rampLength}`} />
                    <Row k="Edge glyph" v={cell.edge ? 'yes' : 'no'} />
                    <Row k="Palette" v={cell.paletteId} />
                    <div className="mt-2 break-all rounded border border-line bg-black p-2 text-[12px] text-accent">{cell.ramp}</div>
                    <div className="mt-2 text-[11px] text-muted">Mapping: L = 0.299R + 0.587G + 0.114B → brightness / contrast / gamma → pick ramp character by L × (length − 1).</div>
                  </>
                )}
              </>
            ) : <Notice>Move the mouse over the stage.</Notice>}
          </Panel>
          <Panel title="Character usage (this frame)">
            {usage.map((u) => (
              <div key={u.char} className="flex items-center gap-2 py-0.5">
                <span className="w-4 text-center text-accent">{u.char === ' ' ? '␠' : u.char}</span>
                <div className="h-2 flex-1 rounded bg-line"><div className="h-full rounded bg-accent" style={{ width: `${(u.count / maxU) * 100}%` }} /></div>
                <span className="w-14 text-right text-[11px] text-muted">{u.count}</span>
              </div>
            ))}
            {usage.length === 0 && <Notice>No frame yet.</Notice>}
          </Panel>
          <Button onClick={() => setCell(null)}>Clear selection</Button>
        </div>
      </div>
    </div>
  );
}

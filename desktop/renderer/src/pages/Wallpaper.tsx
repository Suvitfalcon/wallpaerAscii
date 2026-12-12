import { useEffect, useState } from 'react';
import { FilePlus2, Film, Image as ImageIcon, Pause, Play, Trash2 } from 'lucide-react';
import type { WallpaperRecord } from '@shared/types/render';
import type { StageStats } from '../engine/stage.web';
import { MonitorSelect } from '../components/MonitorSelect';
import { Preview } from '../components/Preview';
import { Button, Notice, PageHeader, Panel, SelectField, Segmented, Slider, formatDuration } from '../components/ui';
import { useRenderStore } from '../stores/renderStore';

function Thumb({ id }: { id: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    window.asciiLive.wallpaper.thumbnail(id).then((s) => alive && setSrc(s)).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);
  return src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center text-muted"><Film size={20} /></div>;
}

export function Wallpaper() {
  const state = useRenderStore((s) => s.state)!;
  const patch = useRenderStore((s) => s.patch);
  const preset = useRenderStore((s) => s.preset);
  const setError = useRenderStore((s) => s.setError);
  const setNotice = useRenderStore((s) => s.setNotice);
  const [library, setLibrary] = useState<WallpaperRecord[]>([]);
  const [stats, setStats] = useState<StageStats | null>(null);
  const [playing, setPlaying] = useState(true);
  const [busy, setBusy] = useState(false);
  const s = state.settings;

  const reload = () => window.asciiLive.wallpaper.list().then(setLibrary).catch((e) => setError(String(e)));
  useEffect(() => { void reload(); }, [state.wallpaper?.id, state.profileId]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)); } finally { setBusy(false); }
  };

  const importFile = () => run(async () => {
    const rec = await window.asciiLive.wallpaper.pickAndImport();
    if (rec) { setNotice(`Imported ${rec.originalName}`); await reload(); }
  });

  return (
    <div>
      <PageHeader title="Wallpaper" subtitle="Import a video or image and tune how it becomes ASCII." right={
        <div className="flex items-center gap-3"><MonitorSelect /><Button variant="primary" onClick={importFile} disabled={busy}><FilePlus2 size={14} /> Import video / image</Button></div>
      } />

      <div className="grid grid-cols-[1fr_340px] gap-6">
        <div className="flex flex-col gap-6">
          <Panel title="ASCII preview" action={<Button onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause preview' : 'Play preview'}</Button>}>
            <Preview playing={playing} onStats={setStats} />
            <div className="mt-2 flex justify-between text-[11px] text-muted">
              <span>{state.wallpaper ? state.wallpaper.originalName : 'No wallpaper selected'}</span>
              <span>{stats ? `${stats.cols}×${stats.rows} cells · ${stats.fps.toFixed(0)} fps${stats.durationSec ? ` · ${formatDuration(stats.progressSec)} / ${formatDuration(stats.durationSec)}` : ''}` : ''}</span>
            </div>
            {stats && stats.durationSec > 0 && (
              <div className="mt-2 h-1 overflow-hidden rounded bg-line"><div className="h-full bg-accent" style={{ width: `${Math.min(100, (stats.progressSec / stats.durationSec) * 100)}%` }} /></div>
            )}
            {stats?.streamError && <div className="mt-2"><Notice tone="warn">{stats.streamError}</Notice></div>}
          </Panel>

          <Panel title={`Library (${library.length})`}>
            {library.length === 0 && <Notice>Your imported wallpapers appear here. Videos loop seamlessly; images are shown as still ASCII art.</Notice>}
            <div className="grid grid-cols-3 gap-3">
              {library.map((w) => (
                <div key={w.id} className={`group overflow-hidden rounded-md border ${w.isActive ? 'border-accent shadow-[0_0_14px_-4px_var(--accent-glow)]' : 'border-line'}`}>
                  <button className="block aspect-video w-full overflow-hidden bg-black" onClick={() => run(async () => { await window.asciiLive.wallpaper.activate(w.id); await reload(); })} title="Use as wallpaper">
                    <Thumb id={w.id} />
                  </button>
                  <div className="flex items-center justify-between gap-2 p-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 truncate text-[12px] text-white">{w.type === 'video' ? <Film size={11} /> : <ImageIcon size={11} />}<span className="truncate">{w.originalName}</span></div>
                      <div className="text-[10px] text-muted">{w.info.width}×{w.info.height}{w.type === 'video' ? ` · ${formatDuration(w.info.durationSec)}` : ''}{w.isActive ? ' · active' : ''}</div>
                    </div>
                    <button className="text-muted hover:text-red-400" aria-label={`Remove ${w.originalName}`} onClick={() => run(async () => { await window.asciiLive.wallpaper.remove(w.id); await reload(); })}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Performance preset">
            <Segmented value={state.preset} onChange={(v) => v !== 'custom' && void preset(v)} options={[{ value: 'low', label: 'Low' }, { value: 'balanced', label: 'Balanced' }, { value: 'high', label: 'High' }, { value: 'custom', label: 'Custom' }]} />
            <div className="mt-2 text-[11px] text-muted">Effective now: {state.effective.fps} fps · {state.effective.cellSize}px cells · {state.effective.resolution}</div>
          </Panel>
          <Panel title="Density & speed">
            <Slider label="Frame rate" value={s.fps} min={1} max={60} onChange={(v) => patch({ fps: v })} format={(v) => `${v} fps`} />
            <Slider label="Character size" value={s.cellSize} min={4} max={40} onChange={(v) => patch({ cellSize: v })} format={(v) => `${v}px`} hint="Smaller = more characters = more detail." />
            <SelectField label="Decode resolution cap" value={s.resolution} onChange={(v) => patch({ resolution: v })} options={[{ value: 'native', label: 'Native' }, { value: '1080p', label: '1080p' }, { value: '720p', label: '720p' }, { value: '480p', label: '480p' }]} />
            <SelectField label="Fit" value={s.fit} onChange={(v) => patch({ fit: v })} options={[{ value: 'cover', label: 'Cover (fill, crop edges)' }, { value: 'contain', label: 'Contain (letterbox)' }, { value: 'stretch', label: 'Stretch' }]} />
          </Panel>
          <Panel title="Tone">
            <Slider label="Brightness" value={s.brightness} min={-1} max={1} step={0.01} onChange={(v) => patch({ brightness: v })} format={(v) => v.toFixed(2)} />
            <Slider label="Contrast" value={s.contrast} min={0} max={3} step={0.01} onChange={(v) => patch({ contrast: v })} format={(v) => v.toFixed(2)} />
            <Slider label="Gamma" value={s.gamma} min={0.2} max={3} step={0.01} onChange={(v) => patch({ gamma: v })} format={(v) => v.toFixed(2)} />
            <Slider label="Temporal smoothing" value={s.smoothing} min={0} max={0.95} step={0.01} onChange={(v) => patch({ smoothing: v })} format={(v) => v.toFixed(2)} hint="Reduces flicker between frames." />
            <Slider label="Edge enhancement" value={s.edge} min={0} max={1} step={0.01} onChange={(v) => patch({ edge: v })} format={(v) => (v === 0 ? 'off' : v.toFixed(2))} hint="Uses - | / \ along strong edges." />
          </Panel>
        </div>
      </div>
    </div>
  );
}

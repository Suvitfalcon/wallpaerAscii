import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { StageStats } from '../engine/stage.web';
import { MonitorSelect } from '../components/MonitorSelect';
import { Preview } from '../components/Preview';
import { Button, Notice, PageHeader, Panel, Row, Stat, Toggle, formatDuration } from '../components/ui';
import { useAppStore } from '../stores/appStore';
import { useRenderStore } from '../stores/renderStore';

export function Dashboard() {
  const settings = useAppStore((s) => s.settings);
  const info = useAppStore((s) => s.info);
  const state = useRenderStore((s) => s.state)!;
  const status = useRenderStore((s) => s.status);
  const system = useRenderStore((s) => s.system);
  const displays = useRenderStore((s) => s.displays);
  const setError = useRenderStore((s) => s.setError);
  const refreshStatus = useRenderStore((s) => s.refreshStatus);
  const navigate = useAppStore((s) => s.navigate);
  const [stats, setStats] = useState<StageStats | null>(null);
  const [playing, setPlaying] = useState(true);

  const toggleWallpaper = async (on: boolean) => {
    try {
      useAppStore.setState({ settings: { ...settings, wallpaperEnabled: on } });
      await window.asciiLive.wallpaper.setEnabled(on);
      await refreshStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const windows = status?.windows ?? [];
  const active = windows.filter((w) => w.attached);

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Live status of your ASCII wallpaper." right={<MonitorSelect />} />

      <div className="grid grid-cols-4 gap-4">
        <Stat label="Wallpaper" value={status?.enabled ? 'ON' : 'OFF'} hint={status?.message} />
        <Stat label="Monitors attached" value={`${active.length} / ${displays.length}`} hint={status?.hostRunning ? `host: ${status.hostMode}` : 'host not running'} />
        <Stat label="Render" value={stats ? `${stats.fps.toFixed(0)} fps` : '…'} hint={stats ? `${stats.cols}×${stats.rows} cells · ${stats.renderer} · ${stats.frameMs.toFixed(1)} ms` : undefined} />
        <Stat label="Quality" value={state.effective.qualityLevel === 0 ? 'Full' : `Reduced ${state.effective.qualityLevel}`} hint={`${state.effective.fps} fps · ${state.effective.cellSize}px · ${state.effective.resolution}`} />
      </div>

      <div className="mt-6 grid grid-cols-[1fr_320px] gap-6">
        <Panel title="Live preview" action={
          <Button onClick={() => setPlaying((p) => !p)} title="Pause or resume the preview only">{playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}</Button>
        }>
          <Preview playing={playing} onStats={setStats} />
          {stats?.streamError && <div className="mt-2"><Notice tone="warn">{stats.streamError}</Notice></div>}
          {!state.wallpaper && (
            <div className="mt-3"><Notice>No wallpaper selected yet. <button className="text-accent underline" onClick={() => navigate('wallpaper')}>Import a video or image</button>.</Notice></div>
          )}
          {stats && stats.durationSec > 0 && (
            <div className="mt-3 text-[11px] text-muted">{formatDuration(stats.progressSec)} / {formatDuration(stats.durationSec)} · frame {stats.frame}</div>
          )}
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Desktop wallpaper">
            <Toggle checked={settings.wallpaperEnabled} onChange={toggleWallpaper} label="Show on desktop" description="Renders behind your icons, taskbar and windows. Closing this window does not stop it." disabled={status ? !status.supported : false} />
            {status && !status.supported && <Notice tone="warn">{status.message}</Notice>}
          </Panel>
          <Panel title="Now playing">
            <Row k="Profile" v={state.profileName} />
            <Row k="File" v={state.wallpaper?.originalName ?? '—'} />
            <Row k="Type" v={state.wallpaper?.type ?? '—'} />
            <Row k="Source" v={state.wallpaper ? `${state.wallpaper.info.width}×${state.wallpaper.info.height} @ ${state.wallpaper.info.fps.toFixed(1)}` : '—'} />
            <Row k="Widgets" v={String(state.widgets.length)} />
          </Panel>
          <Panel title="System">
            <Row k="CPU" v={`${system.cpu.usage.toFixed(0)} %`} />
            <Row k="RAM" v={system.ram.total ? `${((system.ram.used / system.ram.total) * 100).toFixed(0)} %` : '—'} />
            <Row k="GPU" v={system.gpu.usage === null ? 'N/A' : `${system.gpu.usage.toFixed(0)} %`} />
            <Row k="FFmpeg" v={info?.ffmpegVersion || '—'} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

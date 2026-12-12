import { useEffect, useState } from 'react';
import { Download, RotateCcw, Trash2, Upload, UserPlus } from 'lucide-react';
import { ACCENT_THEMES } from '@shared/constants/defaults';
import type { GpuInfo } from '@shared/types/system';
import { Button, Notice, PageHeader, Panel, Row, SelectField, Toggle, TextField, ColorField } from '../components/ui';
import { resolveAccent, useAppStore } from '../stores/appStore';
import { useRenderStore } from '../stores/renderStore';

export function Settings() {
  const info = useAppStore((s) => s.info);
  const settings = useAppStore((s) => s.settings);
  const profiles = useAppStore((s) => s.profiles);
  const update = useAppStore((s) => s.updateSetting);
  const store = useAppStore();
  const status = useRenderStore((s) => s.status);
  const displays = useRenderStore((s) => s.displays);
  const setError = useRenderStore((s) => s.setError);
  const setNotice = useRenderStore((s) => s.setNotice);
  const refreshStatus = useRenderStore((s) => s.refreshStatus);
  const [gpu, setGpu] = useState<GpuInfo | null>(null);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);

  useEffect(() => { void window.asciiLive.system.gpu().then(setGpu).catch(() => undefined); }, []);

  const guard = (fn: () => Promise<unknown>) => () => fn().catch((e) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)));
  const toggleMonitor = (id: string, on: boolean) => update('disabledMonitors', on ? settings.disabledMonitors.filter((x) => x !== id) : [...new Set([...settings.disabledMonitors, id])]);

  return (
    <div>
      <PageHeader title="Settings" subtitle="Startup, monitors, performance, profiles and data." />
      <div className="grid grid-cols-2 gap-6">
        <div className="flex flex-col gap-6">
          <Panel title="General">
            <Toggle checked={settings.launchAtStartup} onChange={(v) => update('launchAtStartup', v)} label="Start with Windows" description="Off by default. Registers ASCII LIVE to start when you sign in." />
            <Toggle checked={settings.closeToTray} onChange={(v) => update('closeToTray', v)} label="Close settings to tray" description="The wallpaper keeps running when you close this window." />
            <SelectField label="App accent" value={settings.accentTheme} onChange={(v) => update('accentTheme', v)} options={[...Object.entries(ACCENT_THEMES).map(([k, t]) => ({ value: k as keyof typeof ACCENT_THEMES | 'custom', label: t.label })), { value: 'custom', label: 'Custom' }]} />
            {settings.accentTheme === 'custom' && <ColorField label="Custom accent" value={settings.customAccent} onChange={(v) => update('customAccent', v)} />}
            <div className="text-[11px] text-muted">Current accent {resolveAccent(settings)}</div>
          </Panel>

          <Panel title="Wallpaper">
            <Toggle checked={settings.wallpaperEnabled} onChange={guard(async () => { await window.asciiLive.wallpaper.setEnabled(!settings.wallpaperEnabled); await refreshStatus(); })} label="Live wallpaper enabled" />
            <SelectField label="Monitors" value={settings.monitorMode} onChange={(v) => update('monitorMode', v)} options={[{ value: 'all', label: 'All monitors' }, { value: 'primary', label: 'Primary monitor only' }]} />
            {settings.monitorMode === 'all' && displays.map((d, i) => (
              <Toggle key={d.id} checked={!settings.disabledMonitors.includes(d.id)} onChange={(v) => toggleMonitor(d.id, v)} label={`Monitor ${i + 1}${d.primary ? ' (main)' : ''}`} description={`${d.pxWidth}×${d.pxHeight} · scale ${d.scaleFactor}`} />
            ))}
            <Toggle checked={settings.pauseWhenObscured} onChange={(v) => update('pauseWhenObscured', v)} label="Pause when covered" description="Stops rendering a monitor while a maximised window hides it." />
            <Toggle checked={settings.copyMedia} onChange={(v) => update('copyMedia', v)} label="Copy imported media into the library" description="Keeps the wallpaper working if you move the original file." />
            <div className="mt-3">
              <Button onClick={guard(async () => { await window.asciiLive.wallpaper.restoreOriginal(); await refreshStatus(); setNotice('Original Windows wallpaper restored'); })}><RotateCcw size={12} /> Restore original wallpaper</Button>
            </div>
          </Panel>

          <Panel title="Performance">
            <Toggle checked={settings.batterySaver} onChange={(v) => update('batterySaver', v)} label="Battery saver" description="Lowers frame rate and density while running on battery." />
            <div className="text-[11px] text-muted">Quality also drops automatically if rendering cannot keep up, and the wallpaper pauses when it is fully covered or the session is locked.</div>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Profiles">
            <ul className="mb-3 divide-y divide-line">
              {profiles.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                  {renaming?.id === p.id ? (
                    <input autoFocus className="al-input flex-1" value={renaming.name} onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') { void store.renameProfile(p.id, renaming.name); setRenaming(null); } if (e.key === 'Escape') setRenaming(null); }} onBlur={() => setRenaming(null)} />
                  ) : (
                    <button className="truncate text-left text-white" onDoubleClick={() => setRenaming({ id: p.id, name: p.name })} title="Double-click to rename">{p.name}{p.isActive && <span className="ml-2 text-accent">● active</span>}</button>
                  )}
                  <div className="flex gap-1">
                    {!p.isActive && <Button onClick={() => void store.activateProfile(p.id).then(() => useRenderStore.getState().init())}>Activate</Button>}
                    {!p.isActive && profiles.length > 1 && <Button variant="danger" onClick={() => void store.deleteProfile(p.id)} title="Delete profile"><Trash2 size={12} /></Button>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-end gap-2">
              <div className="flex-1"><TextField label="New profile" value={newName} onChange={setNewName} placeholder="Work, Gaming…" maxLength={40} /></div>
              <Button disabled={!newName.trim()} onClick={() => { void store.createProfile(newName.trim()); setNewName(''); }}><UserPlus size={12} /> Create</Button>
            </div>
          </Panel>

          <Panel title="Import / export">
            <div className="flex gap-2">
              <Button onClick={guard(async () => { const p = await window.asciiLive.data.exportProfile(); if (p) setNotice(`Exported to ${p}`); })}><Download size={12} /> Export profile</Button>
              <Button onClick={guard(async () => { const st = await window.asciiLive.data.importProfile(); if (st) { useRenderStore.getState().setState(st); await store.refreshProfiles(); setNotice('Profile imported as a new profile'); } })}><Upload size={12} /> Import profile</Button>
            </div>
            <div className="mt-2 text-[11px] text-muted">Imports are validated; imported code widgets get no permissions until you grant them.</div>
          </Panel>

          <Panel title="Wallpaper host">
            {status ? (
              <>
                <Row k="Supported" v={status.supported ? 'yes' : 'no (Windows only)'} />
                <Row k="Host process" v={status.hostRunning ? `running (${status.hostMode}${status.hostBuild ? `, build ${status.hostBuild}` : ''})` : 'not running'} />
                {status.windows.map((w) => <Row key={w.monitorId} k={`Monitor ${w.monitorId}`} v={`${w.attached ? 'attached' : 'detached'}${w.paused ? ` · paused (${w.pauseReasons.join(', ')})` : ''}`} />)}
                <Row k="Original wallpaper" v={status.originalWallpaper ?? '—'} />
                <div className="mt-2"><Notice>{status.message}</Notice></div>
              </>
            ) : <Notice>Loading…</Notice>}
          </Panel>

          <Panel title="About">
            <Row k="Version" v={info?.version ?? '—'} />
            <Row k="Electron / Chromium" v={`${info?.electron} / ${info?.chrome}`} />
            <Row k="FFmpeg" v={info?.ffmpegVersion || '—'} />
            <Row k="Renderer" v={gpu?.renderer || '—'} />
            <Row k="Database" v={info ? `${info.databasePath} (schema v${info.schemaVersion})` : '—'} />
            <Row k="Data folder" v={info?.userDataPath ?? '—'} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

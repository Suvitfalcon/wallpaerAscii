import type { ReactNode } from 'react';
import {
  Activity,
  Code2,
  Film,
  LayoutDashboard,
  Minus,
  Palette,
  ScanSearch,
  Settings as SettingsIcon,
  Square,
  X,
  Blocks,
  type LucideIcon
} from 'lucide-react';
import { useAppStore, type PageId } from '../stores/appStore';
import { useRenderStore } from '../stores/renderStore';
import { APP_TAGLINE } from '@shared/constants/defaults';

const NAV: { id: PageId; label: string; icon: LucideIcon }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'wallpaper', label: 'Wallpaper', icon: Film },
  { id: 'widgets', label: 'Widgets', icon: Blocks },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'inspector', label: 'Character Inspector', icon: ScanSearch },
  { id: 'developer', label: 'Developer Studio', icon: Code2 },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
];

function TitleBar() {
  const api = window.asciiLive.window;
  const btn = 'no-drag grid h-8 w-11 place-items-center text-muted transition-colors hover:bg-raised hover:text-white';
  return (
    <div className="drag flex h-8 shrink-0 items-center justify-between border-b border-line bg-surface pl-4">
      <div className="flex items-center gap-2 text-[11px] tracking-[0.2em] text-muted">
        <Activity size={13} className="text-accent" /> ASCII LIVE
      </div>
      <div className="flex">
        <button className={btn} onClick={api.minimize} aria-label="Minimize">
          <Minus size={14} />
        </button>
        <button className={btn} onClick={api.toggleMaximize} aria-label="Maximize">
          <Square size={11} />
        </button>
        <button className={`${btn} hover:!bg-red-600`} onClick={api.close} aria-label="Close to tray">
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

function Sidebar() {
  const page = useAppStore((s) => s.page);
  const navigate = useAppStore((s) => s.navigate);
  const version = useAppStore((s) => s.info?.version);

  return (
    <nav className="flex w-60 shrink-0 flex-col border-r border-line bg-surface p-3">
      <div className="px-3 pb-5 pt-3">
        <pre className="text-[10px] leading-[11px] text-accent" aria-hidden>
          {`┌─┐┌─┐┌─┐┬┬\n├─┤└─┐│  ││\n┴ ┴└─┘└─┘┴┴`}
        </pre>
        <div className="mt-2 text-sm font-semibold tracking-[0.3em] text-white">LIVE</div>
      </div>
      <ul className="flex flex-col gap-1">
        {NAV.map(({ id, label, icon: Icon }) => {
          const active = page === id;
          return (
            <li key={id}>
              <button
                onClick={() => navigate(id)}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-all ${
                  active
                    ? 'border-[color-mix(in_srgb,var(--accent)_40%,transparent)] bg-[var(--accent-soft)] text-accent shadow-[0_0_16px_-8px_var(--accent-glow)]'
                    : 'border-transparent text-muted hover:bg-raised hover:text-white'
                }`}
              >
                <Icon size={16} />
                <span>{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto px-3 pb-2 text-[10px] leading-4 text-muted">
        <div>{APP_TAGLINE}</div>
        <div className="mt-1 text-[#4a4a4a]">v{version ?? '…'}</div>
      </div>
    </nav>
  );
}

export function AppLayout({ children }: { children: ReactNode }) {
  const appError = useAppStore((s) => s.error);
  const renderError = useRenderStore((s) => s.error);
  const notice = useRenderStore((s) => s.notice);
  const error = appError ?? renderError;
  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="relative min-w-0 flex-1 overflow-y-auto bg-ink p-8">
          {error && (
            <div role="alert" className="mb-5 flex items-center justify-between rounded-md border border-red-900 bg-red-950/40 px-4 py-2 text-[12px] text-red-300">
              <span>{error}</span>
              <button className="ml-4 text-red-300 hover:text-white" onClick={() => { useAppStore.getState().setError(null); useRenderStore.getState().setError(null); }}>dismiss</button>
            </div>
          )}
          {notice && !error && (
            <div role="status" className="mb-5 flex items-center justify-between rounded-md border border-[color-mix(in_srgb,var(--accent)_40%,transparent)] bg-[var(--accent-soft)] px-4 py-2 text-[12px] text-accent">
              <span>{notice}</span>
              <button className="ml-4 hover:text-white" onClick={() => useRenderStore.getState().setNotice(null)}>dismiss</button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

import { useEffect } from 'react';
import { AppLayout } from './layouts/AppLayout';
import { Appearance } from './pages/Appearance';
import { Dashboard } from './pages/Dashboard';
import { DeveloperStudio } from './pages/DeveloperStudio';
import { Inspector } from './pages/Inspector';
import { Settings } from './pages/Settings';
import { Wallpaper } from './pages/Wallpaper';
import { Widgets } from './pages/Widgets';
import { resolveAccent, useAppStore, type PageId } from './stores/appStore';
import { useRenderStore } from './stores/renderStore';

const PAGES: Record<PageId, () => React.JSX.Element> = {
  dashboard: Dashboard,
  wallpaper: Wallpaper,
  widgets: Widgets,
  appearance: Appearance,
  inspector: Inspector,
  developer: DeveloperStudio,
  settings: Settings
};

export function App() {
  const page = useAppStore((s) => s.page);
  const ready = useAppStore((s) => s.ready);
  const settings = useAppStore((s) => s.settings);
  const init = useAppStore((s) => s.init);
  const initRender = useRenderStore((s) => s.init);
  const renderReady = useRenderStore((s) => s.state !== null);

  useEffect(() => {
    void init();
    void initRender();
  }, [init, initRender]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', resolveAccent(settings));
  }, [settings]);

  if (!ready || !renderReady) return <div className="grid h-full place-items-center text-muted">Loading…</div>;

  const Page = PAGES[page];
  return (
    <AppLayout>
      <div className="page-enter">
        <Page key={page} />
      </div>
    </AppLayout>
  );
}

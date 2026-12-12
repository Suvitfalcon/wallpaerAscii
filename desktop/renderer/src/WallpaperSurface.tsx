import { useEffect, useRef, useState } from 'react';
import { StageController } from './engine/stage.web';
import { useRenderStore } from './stores/renderStore';

/** The page loaded inside each wallpaper window. It contains one canvas and nothing else: widgets are drawn onto it. */
export function WallpaperSurface({ monitorId }: { monitorId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('wallpaper-surface');
    const api = window.asciiLive;
    let stage: StageController | null = null;
    const unsubs: (() => void)[] = [];
    (async () => {
      try {
        const [state, system] = await Promise.all([api.getState(), api.system.get()]);
        useRenderStore.setState({ state, system, monitorId });
        stage = new StageController(ref.current!, { monitorId, mode: 'wallpaper' });
        stage.setState(state);
        stage.setSystem(system);
        unsubs.push(
          api.onState((s) => stage?.setState(s)),
          api.system.onSnapshot((s) => stage?.setSystem(s))
        );
        const ro = new ResizeObserver(() => stage?.resize());
        ro.observe(ref.current!);
        unsubs.push(() => ro.disconnect());
      } catch (e) {
        setFailure(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      for (const u of unsubs) u();
      stage?.destroy();
    };
  }, [monitorId]);

  return (
    <>
      <canvas ref={ref} style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', display: 'block' }} />
      {failure && <pre style={{ position: 'fixed', left: 16, top: 16, color: '#f55', font: '12px monospace' }}>{failure}</pre>}
    </>
  );
}

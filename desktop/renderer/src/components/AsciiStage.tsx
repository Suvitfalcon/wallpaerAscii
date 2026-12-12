import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';
import type { DebugView } from '../../../../engines/ascii-engine/processor';
import { StageController, type StageMode, type StageStats } from '../engine/stage.web';
import { useRenderStore } from '../stores/renderStore';

interface Props {
  mode: StageMode;
  monitorId: string;
  /** Width/height of the real monitor, used for the preview's aspect ratio. */
  aspect: number;
  /** CSS width of the real monitor so preview density matches the real wallpaper. */
  referenceWidth?: number;
  playing?: boolean;
  debug?: DebugView;
  controllerRef?: MutableRefObject<StageController | null>;
  onStats?: (s: StageStats) => void;
  onPointer?: (e: React.PointerEvent<HTMLDivElement>, c: StageController) => void;
  className?: string;
  children?: ReactNode;
}

/** A canvas drawn by the ASCII renderer. Only one stage should be mounted per window (they share one video session slot). */
export function AsciiStage({ mode, monitorId, aspect, referenceWidth, playing = true, debug = 'off', controllerRef, onStats, onPointer, className = '', children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const ctrl = useRef<StageController | null>(null);
  const statsRef = useRef(onStats);
  statsRef.current = onStats;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const c = new StageController(canvas, { monitorId, mode, referenceWidth, onStats: (s) => statsRef.current?.(s) });
    ctrl.current = c;
    if (controllerRef) controllerRef.current = c;
    const st = useRenderStore.getState();
    if (st.state) c.setState(st.state);
    c.setSystem(st.system);
    const unsub = useRenderStore.subscribe((s, prev) => {
      if (s.state !== prev.state && s.state) c.setState(s.state);
      if (s.system !== prev.system) c.setSystem(s.system);
    });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(canvas);
    const io = new IntersectionObserver((entries) => c.setVisible(entries[0]?.isIntersecting ?? true));
    io.observe(canvas);
    const onVis = () => c.setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      c.destroy();
      ctrl.current = null;
      if (controllerRef) controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, monitorId, referenceWidth]);

  useEffect(() => ctrl.current?.setPlaying(playing), [playing]);
  useEffect(() => ctrl.current?.setDebug(debug), [debug]);

  return (
    <div
      ref={wrapRef}
      className={`relative w-full overflow-hidden rounded-md border border-line bg-black ${className}`}
      style={{ aspectRatio: String(aspect) }}
      onPointerDown={(e) => ctrl.current && onPointer?.(e, ctrl.current)}
      onPointerMove={(e) => ctrl.current && e.buttons === 0 && onPointer?.(e, ctrl.current)}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {children}
    </div>
  );
}

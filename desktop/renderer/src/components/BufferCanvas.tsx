import { useEffect, useRef } from 'react';
import { ASCII_FIRST } from '../../../../engines/ascii-engine/palettes';
import { TextBuffer } from '../../../../engines/widget-engine/text-buffer';

interface Props {
  cols: number;
  rows: number;
  /** Called every interval to fill the buffer (it is cleared first when `clear` is not false). */
  render?: (buf: TextBuffer) => void;
  intervalMs?: number;
  /** Optional external buffer that is already being filled elsewhere (e.g. by a sandbox). */
  buffer?: TextBuffer;
  className?: string;
  defaultColor?: number;
}

/** Draws a TextBuffer with plain Canvas 2D. Used for gallery thumbnails and editor previews, not for the wallpaper itself. */
export function BufferCanvas({ cols, rows, render, intervalMs = 1000, buffer, className = '', defaultColor = 0x00ff66 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const own = useRef<TextBuffer | null>(null);
  const renderRef = useRef(render);
  renderRef.current = render;

  useEffect(() => {
    const canvas = ref.current!;
    const buf = buffer ?? (own.current ??= new TextBuffer(cols, rows));
    let alive = true;
    const draw = () => {
      if (!alive) return;
      if (!buffer) {
        buf.resize(cols, rows);
        buf.clear(defaultColor);
        renderRef.current?.(buf);
      }
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      const cw = w / buf.cols, ch = h / buf.rows;
      ctx.font = `${Math.max(5, Math.min(ch * 0.9, cw / 0.6))}px "Cascadia Mono", Consolas, "Courier New", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let y = 0; y < buf.rows; y++) {
        for (let x = 0; x < buf.cols; x++) {
          const i = y * buf.cols + x;
          const bg = buf.bg[i];
          if (bg >= 0) {
            ctx.fillStyle = `#${bg.toString(16).padStart(6, '0')}`;
            ctx.fillRect(x * cw, y * ch, Math.ceil(cw), Math.ceil(ch));
          }
          const idx = buf.idx[i];
          if (idx === 0) continue;
          ctx.fillStyle = `#${buf.fg[i].toString(16).padStart(6, '0')}`;
          ctx.fillText(String.fromCharCode(idx + ASCII_FIRST), x * cw + cw / 2, y * ch + ch / 2);
        }
      }
    };
    draw();
    const t = window.setInterval(draw, intervalMs);
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => {
      alive = false;
      clearInterval(t);
      ro.disconnect();
    };
  }, [cols, rows, intervalMs, buffer, defaultColor]);

  return <canvas ref={ref} className={`block w-full rounded border border-line bg-black ${className}`} style={{ aspectRatio: `${cols * 0.55} / ${rows}` }} />;
}

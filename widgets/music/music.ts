import { cfgBool, chrome, clip } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export const musicWidget: WidgetDef = {
  type: 'music',
  label: 'Music Visualizer',
  description: 'Spectrum bars from the audio your PC is playing (system loopback).',
  defaultSize: { w: 0.3, h: 0.24 },
  defaultRefreshMs: 66,
  fields: [{ key: 'mirror', label: 'Mirror bars from the centre line', type: 'bool', default: false }],
  render(ctx) {
    const { buf, data } = ctx;
    const a = chrome(ctx, 'AUDIO SPECTRUM');
    const { active, bands, error } = data.audio;
    if (!active || bands.length === 0) {
      buf.center(a.y + Math.floor(a.h / 2) - 1, 'NO AUDIO SIGNAL', ctx.accent, a.x, a.w);
      buf.center(a.y + Math.floor(a.h / 2), clip(error ?? 'Play something to see it here', a.w), ctx.dim, a.x, a.w);
      return;
    }
    const mirror = cfgBool(ctx, 'mirror', false);
    const n = Math.max(1, Math.floor(a.w / 2));
    const bottom = a.y + a.h - 1;
    for (let i = 0; i < n; i++) {
      const v = bands[Math.min(bands.length - 1, Math.floor((i / n) * bands.length))] ?? 0;
      const x = a.x + i * 2;
      if (mirror) {
        const half = Math.floor(a.h / 2);
        const len = Math.round(Math.min(1, v) * half);
        for (let r = 0; r < len; r++) {
          const c = r > half * 0.7 ? ctx.accent : ctx.color;
          buf.put(x, a.y + half - r, '#', c);
          buf.put(x, a.y + half + r, '#', c);
        }
      } else {
        const len = Math.round(Math.min(1, v) * a.h);
        for (let r = 0; r < len; r++) buf.put(x, bottom - r, r === len - 1 ? '=' : '#', r > a.h * 0.7 ? ctx.accent : ctx.color);
      }
    }
  }
};

import { PERF_PRESET_VALUES } from '../../shared/constants/render';
import type { EffectiveRender, RenderSettings } from '../../shared/types/render';
import type { PerformancePreset } from '../../shared/types/settings';
import type { PerfReport } from '../../shared/types/system';

export interface PerfContext {
  onBattery: boolean;
  batterySaver: boolean;
}

const MAX_LEVEL = 3;

/**
 * Chooses the settings the renderer really uses. Level 0 is what the user asked for;
 * higher levels (from battery saver or from being unable to hit the target frame time)
 * lower the frame rate first and then use bigger cells.
 */
export function effectiveRender(settings: RenderSettings, level: number, ctx: PerfContext): EffectiveRender {
  let lvl = Math.min(MAX_LEVEL, Math.max(0, level));
  let fps = settings.fps;
  if (ctx.onBattery && ctx.batterySaver) {
    fps = Math.min(fps, 15);
    lvl = Math.max(lvl, 1);
  }
  const fpsSteps = [1, 0.75, 0.5, 0.5];
  const cellSteps = [1, 1, 1.25, 1.5];
  return {
    fps: Math.max(5, Math.round(fps * fpsSteps[lvl])),
    cellSize: Math.round(settings.cellSize * cellSteps[lvl] * 10) / 10,
    resolution: lvl >= 3 && settings.resolution === 'native' ? '1080p' : settings.resolution,
    qualityLevel: lvl
  };
}

export function presetFor(settings: RenderSettings): PerformancePreset {
  for (const name of ['low', 'balanced', 'high'] as const) {
    const p = PERF_PRESET_VALUES[name];
    if (p.fps === settings.fps && p.cellSize === settings.cellSize && p.resolution === settings.resolution && p.smoothing === settings.smoothing) return name;
  }
  return 'custom';
}

/**
 * Dynamic quality: lowers the level after sustained slow frames and raises it again after a long calm period.
 * Reports arrive about every two seconds per window.
 */
export class DynamicQuality {
  level = 0;
  private slow = 0;
  private calm = 0;

  constructor(private readonly slowReportsToDrop = 3, private readonly calmReportsToRecover = 20) {}

  /** Returns true when the level changed. */
  report(r: PerfReport): boolean {
    if (!r.visible || r.targetFps <= 0) return false;
    const budget = 1000 / r.targetFps;
    const overloaded = r.avgFrameMs > budget * 0.85 || r.fps < r.targetFps * 0.7;
    const comfortable = r.avgFrameMs < budget * 0.4 && r.fps >= r.targetFps * 0.9;
    if (overloaded) {
      this.slow++;
      this.calm = 0;
      if (this.slow >= this.slowReportsToDrop && this.level < MAX_LEVEL) {
        this.level++;
        this.slow = 0;
        return true;
      }
    } else if (comfortable) {
      this.calm++;
      this.slow = 0;
      if (this.calm >= this.calmReportsToRecover && this.level > 0) {
        this.level--;
        this.calm = 0;
        return true;
      }
    } else {
      this.slow = 0;
    }
    return false;
  }

  reset(): void {
    this.level = 0;
    this.slow = 0;
    this.calm = 0;
  }
}

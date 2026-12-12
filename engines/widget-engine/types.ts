import type { SystemData } from '../../shared/types/system';
import type { FieldDef, WidgetStyle, WidgetType } from '../../shared/types/widgets';
import type { Rect, TextBuffer } from './text-buffer';

export interface WidgetContext {
  buf: TextBuffer;
  cols: number;
  rows: number;
  config: Record<string, unknown>;
  style: WidgetStyle;
  data: SystemData;
  /** Wall clock in ms. */
  now: number;
  /** Packed colours derived from style. */
  color: number;
  accent: number;
  dim: number;
  /** Per-instance scratch space that survives between renders. */
  state: Record<string, unknown>;
}

export interface WidgetDef {
  type: WidgetType;
  label: string;
  description: string;
  /** Default size as fractions of the monitor. */
  defaultSize: { w: number; h: number };
  defaultRefreshMs: number;
  fields: FieldDef[];
  /** Draws into ctx.buf. The buffer has been cleared. */
  render(ctx: WidgetContext): void;
}

export interface ChromeResult extends Rect {}

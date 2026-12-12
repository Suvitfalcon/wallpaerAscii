import type { SystemData } from '@shared/types/system';
import type { WidgetStyle, WidgetType } from '@shared/types/widgets';
import { WIDGET_REGISTRY } from '../../../../engines/widget-engine/registry';
import { hexToNumber, type TextBuffer } from '../../../../engines/widget-engine/text-buffer';
import { DEFAULT_WIDGET_STYLE } from '@shared/utils/widget-validate';

/** Draws one built-in widget into a buffer with real data. Used by gallery thumbnails and the builder preview. */
export function drawWidget(type: WidgetType, buf: TextBuffer, config: Record<string, unknown>, data: SystemData, style: WidgetStyle = DEFAULT_WIDGET_STYLE, state: Record<string, unknown> = {}): void {
  const color = hexToNumber(style.color);
  buf.clear(color);
  try {
    WIDGET_REGISTRY[type].render({ buf, cols: buf.cols, rows: buf.rows, config, style, data, now: data.time || Date.now(), color, accent: hexToNumber(style.accent), dim: (color >> 1) & 0x7f7f7f, state });
  } catch {
    buf.text(1, 1, 'RENDER ERROR', 0xff5555);
  }
  buf.touch();
}

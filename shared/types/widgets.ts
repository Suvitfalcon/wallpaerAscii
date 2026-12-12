export type WidgetType =
  | 'clock'
  | 'calendar'
  | 'cpu'
  | 'ram'
  | 'gpu'
  | 'network'
  | 'weather'
  | 'music'
  | 'goals'
  | 'battery'
  | 'storage'
  | 'terminal'
  | 'panel'
  | 'code';

export type BorderStyle = 'plain' | 'double' | 'dots' | 'rounded' | 'none';

export interface WidgetStyle {
  border: BorderStyle;
  /** Two characters: bar fill and bar empty, e.g. "#-". */
  fill: string;
  color: string;
  accent: string;
  /** Character cell height in CSS pixels. */
  fontSize: number;
}

/** Position and size as fractions of the monitor, so layouts follow resolution and DPI changes. */
export interface WidgetLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

export interface WidgetInstance {
  id: number;
  type: WidgetType;
  name: string;
  config: Record<string, unknown>;
  style: WidgetStyle;
  visible: boolean;
  locked: boolean;
  opacity: number;
  refreshMs: number;
  /** Keyed by monitor id. */
  layouts: Record<string, WidgetLayout>;
}

export type WidgetPermission = 'network' | 'filesystem';

export interface CustomWidgetDef {
  id: number;
  name: string;
  kind: 'builder' | 'code';
  /** builder: JSON panel definition. code: JavaScript or TypeScript source. */
  definition: string;
  language: 'js' | 'ts';
  permissions: WidgetPermission[];
  updatedAt: string;
}

export interface WidgetCreateInput {
  type: WidgetType;
  name?: string;
  config?: Record<string, unknown>;
  style?: Partial<WidgetStyle>;
  refreshMs?: number;
  monitorIds: string[];
  layout?: Partial<WidgetLayout>;
}

export type WidgetPatch = Partial<Pick<WidgetInstance, 'name' | 'config' | 'visible' | 'locked' | 'opacity' | 'refreshMs'>> & {
  style?: Partial<WidgetStyle>;
};

export type FieldType = 'bool' | 'text' | 'number' | 'select' | 'color' | 'textarea' | 'tasks';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  default: unknown;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  help?: string;
}

export interface PanelRow {
  label: string;
  source: string;
  display: 'value' | 'bar' | 'spark';
}

export interface PanelDefinition {
  title: string;
  rows: PanelRow[];
}

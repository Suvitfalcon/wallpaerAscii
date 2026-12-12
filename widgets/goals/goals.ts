import { cfgStr, chrome, clip, pct } from '../../engines/widget-engine/helpers';
import type { WidgetDef } from '../../engines/widget-engine/types';

export interface Task {
  text: string;
  done: boolean;
}

export function readTasks(config: Record<string, unknown>): Task[] {
  const raw = config.tasks;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null)
    .slice(0, 50)
    .map((t) => ({ text: String(t.text ?? '').slice(0, 120), done: t.done === true }));
}

export const goalsWidget: WidgetDef = {
  type: 'goals',
  label: 'Goals & Tasks',
  description: 'A checklist with progress. Edit tasks in the widget settings.',
  defaultSize: { w: 0.24, h: 0.3 },
  defaultRefreshMs: 5000,
  fields: [
    { key: 'title', label: 'Title', type: 'text', default: 'GOALS' },
    { key: 'tasks', label: 'Tasks', type: 'tasks', default: [{ text: 'Add your goals in widget settings', done: false }] }
  ],
  render(ctx) {
    const { buf } = ctx;
    const a = chrome(ctx, cfgStr(ctx, 'title', 'GOALS'));
    const tasks = readTasks(ctx.config);
    const done = tasks.filter((t) => t.done).length;
    let y = a.y;
    if (tasks.length === 0) {
      buf.text(a.x, y, 'No tasks yet', ctx.dim);
      return;
    }
    const listRows = Math.max(0, a.h - 2);
    tasks.slice(0, listRows).forEach((t) => {
      buf.text(a.x, y, clip(`${t.done ? '[x]' : '[ ]'} ${t.text}`, a.w), t.done ? ctx.dim : ctx.color);
      y++;
    });
    if (tasks.length > listRows && listRows > 0) buf.text(a.x + a.w - 6, a.y + listRows - 1, `+${tasks.length - listRows}`, ctx.accent);
    const py = a.y + a.h - 1;
    if (py >= a.y) {
      buf.bar(a.x, py, Math.max(3, a.w - 5), done / tasks.length, ctx.style.fill, ctx.color, ctx.dim);
      buf.textRight(a.x + a.w, py, pct((done / tasks.length) * 100), ctx.accent);
    }
  }
};

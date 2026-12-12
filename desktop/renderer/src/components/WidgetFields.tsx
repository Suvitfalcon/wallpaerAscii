import { Plus, Trash2 } from 'lucide-react';
import type { FieldDef } from '@shared/types/widgets';
import { Button, ColorField, SelectField, Slider, TextField, Toggle } from './ui';

interface Task { text: string; done: boolean }

export function WidgetFields({ fields, config, onChange }: { fields: FieldDef[]; config: Record<string, unknown>; onChange: (config: Record<string, unknown>) => void }) {
  const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
  return (
    <div>
      {fields.map((f) => {
        const v = config[f.key] ?? f.default;
        switch (f.type) {
          case 'bool':
            return <Toggle key={f.key} checked={!!v} onChange={(x) => set(f.key, x)} label={f.label} description={f.help} />;
          case 'text':
            return <TextField key={f.key} label={f.label} value={String(v ?? '')} onChange={(x) => set(f.key, x)} maxLength={80} />;
          case 'number':
            return <Slider key={f.key} label={f.label} value={Number(v)} min={f.min ?? 0} max={f.max ?? 100} onChange={(x) => set(f.key, x)} hint={f.help} />;
          case 'select':
            return <SelectField key={f.key} label={f.label} value={String(v)} options={f.options ?? []} onChange={(x) => set(f.key, x)} />;
          case 'color':
            return <ColorField key={f.key} label={f.label} value={String(v)} onChange={(x) => set(f.key, x)} />;
          case 'textarea':
            return (
              <label key={f.key} className="block py-1.5">
                <div className="mb-1 text-[12px] text-white">{f.label}</div>
                <textarea className="al-input h-24 w-full font-mono" value={String(v ?? '')} onChange={(e) => set(f.key, e.target.value)} maxLength={2000} />
                {f.help && <div className="mt-0.5 text-[11px] text-muted">{f.help}</div>}
              </label>
            );
          case 'tasks': {
            const tasks = (Array.isArray(v) ? v : []) as Task[];
            return (
              <div key={f.key} className="py-1.5">
                <div className="mb-1 text-[12px] text-white">{f.label}</div>
                {tasks.map((t, i) => (
                  <div key={i} className="mb-1 flex items-center gap-2">
                    <input type="checkbox" checked={!!t.done} onChange={(e) => set(f.key, tasks.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} aria-label="done" />
                    <input className="al-input flex-1" value={t.text} maxLength={60} onChange={(e) => set(f.key, tasks.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                    <button className="text-muted hover:text-red-400" aria-label="Remove task" onClick={() => set(f.key, tasks.filter((_, j) => j !== i))}><Trash2 size={12} /></button>
                  </div>
                ))}
                {tasks.length < 20 && <Button onClick={() => set(f.key, [...tasks, { text: 'New goal', done: false }])}><Plus size={12} /> Add task</Button>}
              </div>
            );
          }
          default:
            return null;
        }
      })}
    </div>
  );
}

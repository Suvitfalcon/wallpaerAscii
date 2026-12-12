import type { ReactNode } from 'react';

export function Panel({ title, children, className = '', action }: { title?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={`glow-border rounded-lg bg-panel p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between">
          {title && <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle: string; right?: ReactNode }) {
  return (
    <header className="mb-6 flex items-start justify-between gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-white">
          <span className="text-accent">&gt;</span> {title}
          <span className="cursor-blink ml-1 text-accent">_</span>
        </h1>
        <p className="mt-1 text-muted">{subtitle}</p>
      </div>
      {right}
    </header>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="glow-border rounded-lg bg-panel p-4">
      <div className="text-[10px] uppercase tracking-[0.18em] text-muted">{label}</div>
      <div className="mt-2 truncate text-lg font-semibold text-white">{value}</div>
      {hint && <div className="mt-1 truncate text-[11px] text-muted" title={hint}>{hint}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-6 py-3 ${disabled ? 'opacity-50' : ''}`}>
      <div>
        <div className="text-white">{label}</div>
        {description && <div className="mt-0.5 text-[12px] text-muted">{description}</div>}
      </div>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${checked ? 'border-accent bg-[var(--accent-soft)]' : 'border-line bg-raised'}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full transition-all ${checked ? 'left-6 bg-accent shadow-[0_0_10px_var(--accent-glow)]' : 'left-1 bg-muted'}`} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex flex-wrap rounded-md border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`rounded px-3 py-1.5 text-[12px] capitalize transition-colors ${value === o.value ? 'bg-[var(--accent-soft)] text-accent' : 'text-muted hover:text-white'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format, hint }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; hint?: string }) {
  return (
    <label className="block py-1.5">
      <div className="mb-1 flex justify-between text-[12px]">
        <span className="text-white">{label}</span>
        <span className="text-accent">{format ? format(value) : value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} className="al-range w-full" />
      {hint && <div className="mt-0.5 text-[11px] text-muted">{hint}</div>}
    </label>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange }: { label?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="block py-1.5">
      {label && <div className="mb-1 text-[12px] text-white">{label}</div>}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="al-input w-full">
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}

export function TextField({ label, value, onChange, placeholder, maxLength, mono }: { label?: string; value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number; mono?: boolean }) {
  return (
    <label className="block py-1.5">
      {label && <div className="mb-1 text-[12px] text-white">{label}</div>}
      <input type="text" value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} className={`al-input w-full ${mono ? 'font-mono' : ''}`} />
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center justify-between py-1.5">
      <span className="text-[12px] text-white">{label}</span>
      <span className="flex items-center gap-2">
        <span className="text-[11px] text-muted">{value}</span>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-6 w-9 cursor-pointer rounded border border-line bg-transparent p-0" aria-label={label} />
      </span>
    </label>
  );
}

export function Button({ children, onClick, variant = 'ghost', disabled, title, className = '' }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'danger'; disabled?: boolean; title?: string; className?: string }) {
  const styles = {
    primary: 'border-accent bg-[var(--accent-soft)] text-accent hover:shadow-[0_0_14px_-4px_var(--accent-glow)]',
    ghost: 'border-line bg-surface text-white hover:border-[#3a3a3a]',
    danger: 'border-red-900 bg-red-950/30 text-red-300 hover:border-red-700'
  }[variant];
  return (
    <button onClick={onClick} disabled={disabled} title={title} className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-[12px] transition-all disabled:cursor-not-allowed disabled:opacity-40 ${styles} ${className}`}>
      {children}
    </button>
  );
}

export function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-6 border-b border-line py-2 last:border-0">
      <span className="text-muted">{k}</span>
      <span className="select-text truncate text-right text-white" title={typeof v === 'string' ? v : undefined}>{v}</span>
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  return (
    <div className={`rounded-md border px-3 py-2 text-[12px] ${tone === 'warn' ? 'border-amber-900 bg-amber-950/30 text-amber-200' : 'border-line bg-surface text-muted'}`}>{children}</div>
  );
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

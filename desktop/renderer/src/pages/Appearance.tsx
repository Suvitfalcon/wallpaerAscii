import { useMemo, useState } from 'react';
import { ArrowDownWideNarrow, Check, Save, Trash2 } from 'lucide-react';
import { COLOR_PRESETS, FONT_CHOICES, MAX_CUSTOM_PALETTE } from '@shared/constants/render';
import type { ColorMode, PaletteId } from '@shared/types/render';
import { buildRamp } from '../../../../engines/ascii-engine/palettes';
import { Preview } from '../components/Preview';
import { Button, ColorField, Notice, PageHeader, Panel, SelectField, Slider, TextField, Toggle } from '../components/ui';
import { useRenderStore } from '../stores/renderStore';

/** Measures how much ink each glyph really covers in the chosen font and orders them sparse → dense. */
export function sortByInk(chars: string, font: string): string {
  const unique = [...new Set([...chars])];
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const ink = (ch: string) => {
    g.clearRect(0, 0, 48, 48);
    g.fillStyle = '#fff';
    g.font = `40px ${font}`;
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillText(ch, 24, 26);
    const d = g.getImageData(0, 0, 48, 48).data;
    let sum = 0;
    for (let i = 3; i < d.length; i += 4) sum += d[i];
    return sum;
  };
  return unique.map((ch) => ({ ch, v: ch === ' ' ? -1 : ink(ch) })).sort((a, b) => a.v - b.v).map((x) => x.ch).join('');
}

const COLOR_OPTIONS: { value: ColorMode; label: string }[] = [
  ...(Object.entries(COLOR_PRESETS) as [Exclude<ColorMode, 'original' | 'custom'>, { label: string }][]).map(([k, v]) => ({ value: k as ColorMode, label: v.label })),
  { value: 'original', label: 'Original colours' },
  { value: 'custom', label: 'Custom' }
];

export function Appearance() {
  const state = useRenderStore((s) => s.state)!;
  const themes = useRenderStore((s) => s.themes);
  const patch = useRenderStore((s) => s.patch);
  const setError = useRenderStore((s) => s.setError);
  const setNotice = useRenderStore((s) => s.setNotice);
  const loadThemes = useRenderStore((s) => s.loadThemes);
  const s = state.settings;
  const [themeName, setThemeName] = useState('');
  const ramp = useMemo(() => buildRamp(s.paletteId, s.customPalette, s.reverse), [s.paletteId, s.customPalette, s.reverse]);

  const guard = (fn: () => Promise<unknown>) => () => fn().catch((e) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)));

  return (
    <div>
      <PageHeader title="Appearance" subtitle="Themes, character palette, font and colour." />
      <div className="grid grid-cols-[1fr_360px] gap-6">
        <div className="flex flex-col gap-6">
          <Panel title="Live preview"><Preview /></Panel>

          <Panel title="Themes">
            <div className="grid grid-cols-3 gap-3">
              {themes.map((t) => (
                <div key={t.id} className="rounded-md border border-line bg-surface p-3">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ background: t.accent, boxShadow: `0 0 8px ${t.accent}` }} />
                    <span className="truncate text-white">{t.name}</span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button variant="primary" onClick={guard(async () => { const st = await window.asciiLive.themes.apply(t.id); useRenderStore.getState().setState(st); setNotice(`Applied ${t.name}`); })}><Check size={12} /> Apply</Button>
                    {!t.builtin && <Button variant="danger" onClick={guard(async () => { await window.asciiLive.themes.remove(t.id); await loadThemes(); })} title="Delete theme"><Trash2 size={12} /></Button>}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-end gap-2">
              <div className="flex-1"><TextField label="Save current look as a theme" value={themeName} onChange={setThemeName} placeholder="My theme" maxLength={40} /></div>
              <Button disabled={!themeName.trim()} onClick={guard(async () => { await window.asciiLive.themes.saveCurrent(themeName.trim()); setThemeName(''); await loadThemes(); setNotice('Theme saved'); })}><Save size={12} /> Save</Button>
            </div>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Characters">
            <SelectField label="Palette" value={s.paletteId} onChange={(v: PaletteId) => patch({ paletteId: v })} options={[
              { value: 'standard', label: 'Standard (@%#*+=-:. )' }, { value: 'extended', label: 'Extended (detailed)' }, { value: 'blocks', label: 'Blocks (█▓▒░)' }, { value: 'binary', label: 'Binary (0 1)' }, { value: 'custom', label: 'Custom' }
            ]} />
            {s.paletteId === 'custom' && (
              <>
                <TextField label="Custom palette (sparse → dense)" value={s.customPalette} onChange={(v) => patch({ customPalette: v })} maxLength={MAX_CUSTOM_PALETTE} mono />
                <Button onClick={() => patch({ customPalette: sortByInk(s.customPalette, s.font) })} title="Reorders your characters by how much ink they really use in the selected font"><ArrowDownWideNarrow size={12} /> Sort by ink density</Button>
                <div className="mt-1 text-[11px] text-muted">Only printable ASCII is drawn; other characters are ignored.</div>
              </>
            )}
            <div className="mt-3 rounded border border-line bg-black p-2 text-[13px] tracking-widest text-accent" title="Active ramp, dimmest to brightest">{ramp.join('') || '(empty)'}</div>
            <Toggle checked={s.reverse} onChange={(v) => patch({ reverse: v })} label="Reverse brightness" description="For light backgrounds." />
          </Panel>

          <Panel title="Colour">
            <SelectField label="Colour mode" value={s.colorMode} onChange={(v: ColorMode) => patch({ colorMode: v })} options={COLOR_OPTIONS} />
            {s.colorMode === 'custom' && <ColorField label="Custom colour" value={s.customColor} onChange={(v) => patch({ customColor: v })} />}
            <ColorField label="Background" value={s.background} onChange={(v) => patch({ background: v })} />
          </Panel>

          <Panel title="Typography">
            <SelectField label="Font" value={FONT_CHOICES.find((f) => f.value === s.font)?.value ?? s.font} onChange={(v) => patch({ font: v })} options={FONT_CHOICES.some((f) => f.value === s.font) ? FONT_CHOICES.map((f) => ({ value: f.value, label: f.label })) : [{ value: s.font, label: 'Custom' }, ...FONT_CHOICES.map((f) => ({ value: f.value, label: f.label }))]} />
            <Slider label="Character aspect (width / height)" value={s.charAspect} min={0.3} max={1} step={0.01} onChange={(v) => patch({ charAspect: v })} format={(v) => v.toFixed(2)} />
            <Slider label="Letter spacing" value={s.spacing} min={0} max={10} step={0.5} onChange={(v) => patch({ spacing: v })} format={(v) => `${v}px`} />
          </Panel>
          <Notice>Fonts must be installed on this PC. Missing fonts fall back to a monospace font.</Notice>
        </div>
      </div>
    </div>
  );
}


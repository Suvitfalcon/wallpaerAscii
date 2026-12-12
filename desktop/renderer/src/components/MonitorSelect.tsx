import { useRenderStore } from '../stores/renderStore';
import { Segmented } from './ui';

export function MonitorSelect() {
  const displays = useRenderStore((s) => s.displays);
  const id = useRenderStore((s) => s.monitorId);
  const select = useRenderStore((s) => s.selectMonitor);
  if (displays.length < 2) return null;
  return <Segmented value={id} onChange={select} options={displays.map((d, i) => ({ value: d.id, label: `${i + 1}${d.primary ? ' (main)' : ''} · ${d.pxWidth}×${d.pxHeight}` }))} />;
}

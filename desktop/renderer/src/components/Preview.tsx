import { useState } from 'react';
import type { StageStats } from '../engine/stage.web';
import { useCurrentDisplay } from '../stores/renderStore';
import { AsciiStage } from './AsciiStage';
import type { DebugView } from '../../../../engines/ascii-engine/processor';

/** A live preview of the selected monitor, drawn by the same renderer and settings as the real wallpaper. */
export function Preview({ playing = true, debug = 'off', onStats, className = '' }: { playing?: boolean; debug?: DebugView; onStats?: (s: StageStats) => void; className?: string }) {
  const display = useCurrentDisplay();
  const [err] = useState<string | null>(null);
  const aspect = display ? display.pxWidth / display.pxHeight : 16 / 9;
  return (
    <div className={className}>
      <AsciiStage mode="preview" monitorId={display?.id ?? 'primary'} aspect={aspect} referenceWidth={display?.width ?? 1920} playing={playing} debug={debug} onStats={onStats} />
      {err && <div className="mt-1 text-[11px] text-red-300">{err}</div>}
    </div>
  );
}


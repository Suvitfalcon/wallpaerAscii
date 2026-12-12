export interface DisplayRect {
  id: string;
  primary: boolean;
  /** Physical pixels in virtual-screen coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExistingWindow {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ReconcilePlan {
  create: DisplayRect[];
  remove: string[];
  move: DisplayRect[];
}

/** Decides which wallpaper windows to create, remove or reposition for the current displays. Pure so it can be tested. */
export function planReconcile(
  displays: DisplayRect[],
  existing: ExistingWindow[],
  opts: { mode: 'all' | 'primary'; disabled: string[] }
): ReconcilePlan {
  const wanted = displays.filter((d) => !opts.disabled.includes(d.id) && (opts.mode === 'all' || d.primary));
  const have = new Map(existing.map((e) => [e.id, e]));
  const wantedIds = new Set(wanted.map((d) => d.id));
  return {
    create: wanted.filter((d) => !have.has(d.id)),
    remove: existing.filter((e) => !wantedIds.has(e.id)).map((e) => e.id),
    move: wanted.filter((d) => {
      const e = have.get(d.id);
      return !!e && (e.x !== d.x || e.y !== d.y || e.w !== d.w || e.h !== d.h);
    })
  };
}

export function sameRect(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, tol = 2): boolean {
  return Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol;
}

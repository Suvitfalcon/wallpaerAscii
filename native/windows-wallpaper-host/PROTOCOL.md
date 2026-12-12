# ascii-live-wallpaper-host protocol

Line-delimited JSON, UTF-8, one object per line (`\n`, `\r\n` tolerated). Lines over 1 MiB are dropped.
`stdin` = commands, `stdout` = responses + events, `stderr` = free-form logs (prefixed `[host]`).
HWNDs are **decimal strings**. All coordinates are **physical pixels in virtual-screen coordinates** (may be negative).

## Commands
Every command may carry `"id": <number>`; it is echoed in the response. Response: `{"id":N,"ok":true,...}` or
`{"id":N,"ok":false,"error":"..."}`. Malformed JSON gets `{"ok":false,"error":"invalid JSON: ..."}` (no id).

| Command | Fields | Response extras |
|---|---|---|
| `query` | | `build` (number), `progman` (string), `workerw` (string, `"0"` if none), `mode` (`"classic"` or `"progman-child"`) |
| `attach` | `hwnd`, `x`,`y`,`w`,`h` (w,h > 0) | |
| `move` | `hwnd`, `x`,`y`,`w`,`h` | |
| `detach` | `hwnd` | |
| `get-wallpaper` | | `path` |
| `set-wallpaper` | `path` (may be `""`) | |
| `quit` | | replies, detaches everything, exits 0 |

`attach` re-parents the window into the wallpaper layer (style -> `WS_CHILD|WS_VISIBLE`, exstyle -> `WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE`,
`WS_EX_APPWINDOW` removed), places it at the screen rect, `SWP_NOACTIVATE` always, below the desktop icons. Attaching an already-attached
window acts as `move`. Refused: shell windows (Progman, WorkerW, taskbar, DefView) and any window owned by the Explorer process.
`detach` hides the window and restores original parent/styles/rect. `set-wallpaper` uses `SPI_SETDESKWALLPAPER` with `SPIF_SENDCHANGE`
only (never `SPIF_UPDATEINIFILE`).

## Events
- `{"event":"ready","build":N,"mode":"..."}` once at startup (always emitted, even if no wallpaper layer was found; then attach fails until rediscovery).
- `{"event":"explorer-restarted"}` on the `TaskbarCreated` broadcast, followed (after rediscovery, retried up to ~5 s) by
  `{"event":"reattached","hwnds":["..."],"lost":["..."]}`.
- `{"event":"display-changed"}` on `WM_DISPLAYCHANGE` / `WM_DPICHANGED`. No windows are moved by the host.
- `{"event":"session","state":"lock"|"unlock"}`.
- `{"event":"obscured","monitors":[{"x":0,"y":0,"w":1920,"h":1080,"obscured":false}]}` once at start, then polled every 1000 ms and
  emitted only when something changes (also forced once after `reattached`).

Obscured rule: a monitor (rcMonitor) is obscured if a visible, non-minimized, non-cloaked top-level window that is not ours, not a shell
window (Progman, WorkerW, Shell_TrayWnd, Shell_SecondaryTrayWnd, SHELLDLL_DefView, Windows.UI.Core.CoreWindow) covers >= 95 % of it
(GetWindowRect ∩ monitor). `WS_EX_TOOLWINDOW` windows are ignored unless `WS_EX_TOPMOST`; layered+transparent (click-through) windows are ignored.
`SHQueryUserNotificationState` = BUSY / RUNNING_D3D_FULL_SCREEN / PRESENTATION_MODE marks the primary monitor obscured.

## Exit
stdin EOF, `quit`, console Ctrl event, or `WM_ENDSESSION`(TRUE): detach all, exit 0. (`WM_QUERYENDSESSION` always returns TRUE and does not detach, since another app may still veto.)

## CLI
`--version` prints `ascii-live-wallpaper-host <ver>`. `--restore <file>` reads the first line of a UTF-8 file (BOM ok) and sets that wallpaper
path; missing file => exit 0; API failure => exit 1.

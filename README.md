# ASCII LIVE
<!-- iiiiiiiiiiii -->

*Every Frame. Every Character. Your Desktop.*

A Windows live-wallpaper engine that turns videos and images into animated ASCII art and shows them as your **real desktop wallpaper**, with ASCII widgets drawn on the same surface.

It controls **only the wallpaper layer**. It never replaces Explorer, touches the taskbar, Start menu, icons, notifications, lock/login screen, and never uses a fullscreen always-on-top window.

## Quick start (Windows 10 / 11)

```
npm install
npm run build
npm start          # run the app
npm test           # 80 unit tests
npm run dist       # NSIS installer in release/
```

Requirements: Node 20+. `npm install` fetches Electron, FFmpeg (`ffmpeg-static`) and rebuilds `better-sqlite3`.
The native host is prebuilt at `native/windows-wallpaper-host/build/ascii-live-wallpaper-host.exe`; rebuild with `npm run build:native` (needs MSVC or MinGW).

1. Open **Wallpaper**, import a video or image.
2. Turn on **Show on desktop** (Dashboard). Closing the settings window keeps the wallpaper running (tray icon to quit).
3. Add widgets in **Widgets**, tune looks in **Appearance**.

## Architecture

| Part | Where |
|---|---|
| Settings app (React, TS, Tailwind, Zustand, Lucide) | `desktop/renderer/` |
| Wallpaper windows (same bundle, `?mode=wallpaper`) – one canvas per monitor | `desktop/renderer/src/WallpaperSurface.tsx` |
| Electron main, IPC (allow-listed, validated), SQLite, services | `desktop/main/` |
| Secure preload (`window.asciiLive`) | `desktop/preload/` |
| ASCII engine: palettes, luminance mapping, edges, WebGL2 + Canvas2D glyph renderer | `engines/ascii-engine/` |
| FFmpeg decode: probe, args, bounded frame queue, pacing | `engines/video-engine/` |
| Widgets: text buffer, registry, panel builder, sandbox | `engines/widget-engine/`, `widgets/` |
| System data: CPU, RAM, network, storage, GPU, weather; performance manager | `engines/system-engine/` |
| Themes | `engines/theme-engine/` |
| Native WorkerW/Progman host (C++/Win32) | `native/windows-wallpaper-host/` |
| Tests | `tests/` |

**Pipeline:** FFmpeg decodes to raw RGB at one pixel per character cell (looping seamlessly) → bounded queue (≤6 frames, reused buffers, ffmpeg paused when full) → IPC → luminance `L = 0.299R + 0.587G + 0.114B` with brightness/contrast/gamma, smoothing, optional edge glyphs → GPU draws glyphs from an atlas. A whole video is never converted to text.

**Security:** context isolation on, node integration off, sandboxed renderer, strict CSP, denied permission requests, blocked navigation, every IPC argument validated. Custom widgets run in a sandboxed iframe + Web Worker with no network/file access of their own; `ctx.fetch` (https, public hosts only, 1 MB) and `ctx.fs` (private per-widget folder) go through the main process and need explicitly granted permissions. Imported profiles are strictly validated and imported code gets no permissions.

**Persistence:** SQLite (`profiles, wallpapers, widgets, widget_layouts, themes, user_preferences, custom_widgets`) in `%APPDATA%\ASCII LIVE`. The original wallpaper path is saved and restored when you disable the wallpaper, quit, or uninstall.

## Features by phase
1. Foundation – app shell, secure IPC, SQLite, profiles, settings.
2. Media – import, FFmpeg decode, ASCII mapping, preview, presets.
3. Rendering – glyph atlas, WebGL2 with Canvas2D fallback, palettes, colour modes, Character Inspector.
4. Native wallpaper host – per-monitor attach, Explorer restart recovery, lock/unlock and obscured pause, restore.
5. Widgets – clock, calendar, CPU, RAM, GPU, network, weather, music visualizer, goals, battery, storage, terminal; drag/resize/lock/hide/z-order/opacity per monitor.
6. Builder & SDK – no-code panel builder, Developer Studio (JS/TS, permissions, console, templates).
7. Profiles, themes, import/export, performance manager (battery saver, dynamic quality).
8. Tests, packaging (NSIS), uninstall wallpaper restore.

## What was tested, and what was not

Tested here (Linux, headless Electron + FFmpeg): typecheck, build, 80 unit tests (including real FFmpeg decoding, looping and bounded queue, the host protocol client against a fake host, permission/URL rules, validators, DB), the full UI running in real Electron with WebGL2, the wallpaper surface rendering video plus real widgets, and the widget sandbox (direct network/import blocked, SDK denied without permission).

**Not tested – no Windows machine was available:** the C++ host has only been cross-compiled, never run. Please verify on Windows:
- [ ] Wallpaper appears behind icons, below windows and the taskbar; icons stay clickable.
- [ ] Taskbar, Start menu, notifications unaffected.
- [ ] Kill `explorer.exe` – wallpaper re-attaches.
- [ ] Multiple monitors, mixed DPI, unplug/replug.
- [ ] Win+L lock/unlock; maximised window covering the screen pauses rendering.
- [ ] Windows 11 24H2 layout (progman-child mode) – the least certain path.
- [ ] Disable / quit / uninstall restores your original wallpaper.
- [ ] Music visualizer (system audio loopback) and GPU counters (NVIDIA via `nvidia-smi`; otherwise "N/A").
- [ ] Other wallpaper engines may conflict.

No fixed CPU/RAM figures are claimed; measure with Task Manager. Quality drops automatically if frames can't keep up.

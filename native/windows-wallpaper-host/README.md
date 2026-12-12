# ascii-live-wallpaper-host

Small native Win32 helper (C++17, no third-party libs) that lets Electron put its own BrowserWindow HWND **behind the desktop icons** using the
Progman/WorkerW technique. It only re-parents/positions windows it is handed and listens/polls for events. It never hides, moves, resizes or
destroys Progman/WorkerW/DefView/taskbar/Start or other apps' windows. See `PROTOCOL.md`.

## Layout
`src/main.cpp` (protocol, message loop, events), `src/wallpaper_layer.*` (discovery + attach; version policy in `PreferredModeForBuild`),
`src/json_lite.h` (parser/writer), `tests/json_lite_test.cpp`, `build.cmd`, `CMakeLists.txt`.

## Build (Windows)
- MSVC: open a Developer Command Prompt, run `build.cmd`.
- MinGW-w64: have `g++` on PATH, run `build.cmd`.
- CMake: `cmake -S . -B build-cmake && cmake --build build-cmake --config Release` (output lands in `build/`).
Output: `build\ascii-live-wallpaper-host.exe` (git-ignored).

Subsystem choice: **WIN32 (GUI) subsystem with `wWinMain`**, so no console window can ever flash. Std handles inherited from Node
`spawn(..., {stdio:['pipe','pipe','pipe'], windowsHide:true})` still work because I use raw `ReadFile`/`WriteFile` on `GetStdHandle`, not CRT stdio.
`--version` attaches to the parent console so it prints in cmd.exe. `SetConsoleCtrlHandler` is installed but is a no-op without a console.

## Linux cross-compile check (what was done)
    pip install ziglang
    python3 -m ziglang c++ -std=c++17 -target x86_64-windows-gnu -O2 -Wall -Wextra -municode -Wl,--subsystem,windows \
      -DUNICODE -D_UNICODE src/main.cpp src/wallpaper_layer.cpp -o build/ascii-live-wallpaper-host.exe \
      -lole32 -luser32 -lgdi32 -ldwmapi -lshell32 -lwtsapi32 -ladvapi32
Result: compiles with no warnings and links to a PE32+ GUI x86-64 exe. `build.cmd` / CMake were NOT executed (no Windows toolchain here).

## JSON unit test (any OS)
    g++ -std=c++17 -Wall -Wextra tests/json_lite_test.cpp -o build/json_lite_test && ./build/json_lite_test
Prints `PASS`/`FAIL` per check and a summary; exit code 1 on failure. Covers escapes, surrogates, Windows paths, malformed input, nesting, writer.

## NOT tested (needs a real Windows desktop)
Everything that calls Win32 at runtime: the exe has never been run (not even under Wine). Specifically unverified: Progman/WorkerW discovery on
Win10, Win11 <24H2 and Win11 24H2+; the z-order below SHELLDLL_DefView; coordinate conversion with multi-monitor / negative origins / mixed DPI;
Explorer restart handling; session lock events; obscured heuristics; pipe I/O under Node; `--restore`; build.cmd and CMake.

### Manual test checklist
1. Spawn from Node, send `query`: build/mode/handles look sane; `ready` event arrives.
2. `attach` an Electron window: wallpaper visible, **desktop icons still visible and clickable** (single/double click, drag, right-click menu).
3. Taskbar, Start menu, search and tray unaffected; alt-tab does not list the wallpaper window; focus is never stolen.
4. Kill `explorer.exe` in Task Manager and run a new Explorer task (or Restart): `explorer-restarted` then `reattached` (expect `lost`); Electron recreates.
5. Display hot-plug / resolution / DPI change: `display-changed`; after Electron re-sends `move` the window covers the right rect.
6. Win+L lock/unlock: `session` events.
7. Maximize a normal window on a monitor: `obscured` true for that monitor, false after restore; test a fullscreen game/video (QUNS) on primary.
8. `detach` and `quit`: original wallpaper repainted (`set-wallpaper` with the saved path); kill the parent: host exits on stdin EOF.
9. `ascii-live-wallpaper-host.exe --restore <file>` with present/missing file.

## Known risks
- Windows 11 24H2 (build 26100) layout is based on community reports, not verified here; the policy lives in `PreferredModeForBuild`, and the code falls back to the other layout if the preferred one finds nothing. Future builds may change again.
- Re-parenting an Electron (Chromium) window to a child: GPU/compositor or DPI quirks possible; transparent/layered windows untested.
- A second 0x052C message / `SetParent` into Progman could interact with third-party shells or wallpaper engines.
- Obscured heuristic can false-positive (borderless overlays) or miss cases (window covering < 95 %).
- `SetWindowPos` coordinates assume Progman/WorkerW cover the virtual screen at physical pixels (per-monitor v2 awareness set at startup).
- Explorer restart: window handles are destroyed with WorkerW so `lost` is expected; rediscovery waits up to ~5 s.

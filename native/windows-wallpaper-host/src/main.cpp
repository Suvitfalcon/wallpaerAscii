// ASCII LIVE wallpaper host - see PROTOCOL.md / README.md.
#include "wallpaper_layer.h"

#include <dwmapi.h>
#include <shellapi.h>
#include <shlobj.h>
#include <wtsapi32.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "json_lite.h"

#ifndef DWMWA_CLOAKED
#define DWMWA_CLOAKED 14
#endif

#define HOST_VERSION "0.1.0"

namespace {

constexpr UINT WM_APP_CMD = WM_APP + 1;   // lParam = new std::string (one stdin line)
constexpr UINT WM_APP_EOF = WM_APP + 2;   // stdin closed
constexpr UINT WM_APP_QUIT = WM_APP + 3;  // from console ctrl handler
constexpr UINT_PTR TIMER_POLL = 1;
constexpr UINT_PTR TIMER_REDISCOVER = 2;
constexpr wchar_t kWndClass[] = L"AsciiLiveHostMsgWnd";

WallpaperLayer g_layer;
HWND g_wnd = nullptr;
UINT g_taskbarCreated = 0;
HANDLE g_doneEvent = nullptr;
bool g_quitting = false;
int g_rediscoverTries = 0;
unsigned long g_build = 0;
bool g_havePrevObscured = false;
std::string g_prevObscuredJson;

// ---- tiny RAII lock ---------------------------------------------------------
CRITICAL_SECTION g_outLock;
struct Lock {
  CRITICAL_SECTION* c;
  explicit Lock(CRITICAL_SECTION* cs) : c(cs) { EnterCriticalSection(c); }
  ~Lock() { LeaveCriticalSection(c); }
};

// ---- raw handle IO (works for GUI-subsystem processes with redirected pipes) --
void WriteAll(HANDLE h, const std::string& s) {
  if (!h || h == INVALID_HANDLE_VALUE) return;
  const char* p = s.data();
  size_t left = s.size();
  while (left) {
    DWORD n = 0;
    if (!WriteFile(h, p, static_cast<DWORD>(left > 65536 ? 65536 : left), &n, nullptr) || n == 0) return;
    p += n;
    left -= n;
  }
}
void Log(const std::string& s) { WriteAll(GetStdHandle(STD_ERROR_HANDLE), "[host] " + s + "\n"); }
void WriteLine(const std::string& json) {
  Lock l(&g_outLock);
  WriteAll(GetStdHandle(STD_OUTPUT_HANDLE), json + "\n");  // WriteFile on a pipe is unbuffered => flushed
}

bool Utf8ToWide(const std::string& s, std::wstring& out) {
  out.clear();
  if (s.empty()) return true;
  int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), nullptr, 0);
  if (n <= 0) return false;
  out.resize(n);
  return MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), &out[0], n) > 0;
}
std::string WideToUtf8(const std::wstring& w) {
  if (w.empty()) return "";
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
  if (n <= 0) return "";
  std::string s(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), &s[0], n, nullptr, nullptr);
  return s;
}

void Emit(const jl::Obj& o) { WriteLine(o.build()); }

// ---- DPI ----------------------------------------------------------------------
void SetDpiAwareness() {
  HMODULE u = GetModuleHandleW(L"user32.dll");
  using Fn = BOOL(WINAPI*)(HANDLE);
  if (u) {
    auto fn = reinterpret_cast<Fn>(reinterpret_cast<void*>(GetProcAddress(u, "SetProcessDpiAwarenessContext")));
    if (fn && fn(reinterpret_cast<HANDLE>(-4))) return;  // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    using Fn2 = BOOL(WINAPI*)();
    auto fn2 = reinterpret_cast<Fn2>(reinterpret_cast<void*>(GetProcAddress(u, "SetProcessDPIAware")));
    if (fn2) fn2();
  }
}

// ---- wallpaper helpers --------------------------------------------------------
std::string GetWallpaperPath() {
  wchar_t buf[MAX_PATH + 1] = {0};
  if (!SystemParametersInfoW(SPI_GETDESKWALLPAPER, MAX_PATH, buf, 0)) return "";
  return WideToUtf8(buf);
}
// SPIF_SENDCHANGE only: do NOT persist to the user profile.
bool SetWallpaperPath(const std::wstring& path) {
  return SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, const_cast<wchar_t*>(path.c_str()), SPIF_SENDCHANGE) != 0;
}

// ---- obscured detection -------------------------------------------------------
struct MonInfo { RECT rc; bool primary; };

BOOL CALLBACK EnumMonProc(HMONITOR m, HDC, LPRECT, LPARAM lp) {
  MONITORINFO mi;
  mi.cbSize = sizeof mi;
  if (GetMonitorInfoW(m, &mi)) reinterpret_cast<std::vector<MonInfo>*>(lp)->push_back({mi.rcMonitor, (mi.dwFlags & MONITORINFOF_PRIMARY) != 0});
  return TRUE;
}

BOOL CALLBACK EnumTopProc(HWND h, LPARAM lp) {
  auto* rects = reinterpret_cast<std::vector<RECT>*>(lp);
  if (!IsWindowVisible(h) || IsIconic(h)) return TRUE;
  if (g_layer.IsAttached(h)) return TRUE;
  DWORD cloaked = 0;
  if (SUCCEEDED(DwmGetWindowAttribute(h, DWMWA_CLOAKED, &cloaked, sizeof cloaked)) && cloaked) return TRUE;
  wchar_t cls[256];
  GetClassNameW(h, cls, 256);
  if (IsShellClassName(cls)) return TRUE;
  LONG_PTR ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
  if ((ex & WS_EX_TOOLWINDOW) && !(ex & WS_EX_TOPMOST)) return TRUE;
  if ((ex & WS_EX_LAYERED) && (ex & WS_EX_TRANSPARENT)) return TRUE;  // click-through overlays
  DWORD pid = 0;
  GetWindowThreadProcessId(h, &pid);
  if (pid == GetCurrentProcessId()) return TRUE;
  RECT r;
  if (!GetWindowRect(h, &r) || r.right <= r.left || r.bottom <= r.top) return TRUE;
  rects->push_back(r);
  return TRUE;
}

std::string ComputeObscuredJson() {
  std::vector<MonInfo> mons;
  EnumDisplayMonitors(nullptr, nullptr, EnumMonProc, reinterpret_cast<LPARAM>(&mons));
  std::vector<RECT> wins;
  EnumWindows(EnumTopProc, reinterpret_cast<LPARAM>(&wins));

  bool busy = false;
  QUERY_USER_NOTIFICATION_STATE qs;
  if (SUCCEEDED(SHQueryUserNotificationState(&qs)))
    busy = qs == QUNS_BUSY || qs == QUNS_RUNNING_D3D_FULL_SCREEN || qs == QUNS_PRESENTATION_MODE;

  std::vector<std::string> items;
  for (auto& m : mons) {
    long long mw = m.rc.right - m.rc.left, mh = m.rc.bottom - m.rc.top;
    bool obscured = false;
    for (auto& r : wins) {
      LONG l = r.left > m.rc.left ? r.left : m.rc.left, t = r.top > m.rc.top ? r.top : m.rc.top;
      LONG rr = r.right < m.rc.right ? r.right : m.rc.right, b = r.bottom < m.rc.bottom ? r.bottom : m.rc.bottom;
      if (rr <= l || b <= t) continue;
      long long area = static_cast<long long>(rr - l) * (b - t);
      if (area * 100 >= mw * mh * 95) { obscured = true; break; }
    }
    if (m.primary && busy) obscured = true;
    jl::Obj o;
    o.num("x", m.rc.left).num("y", m.rc.top).num("w", mw).num("h", mh).boolean("obscured", obscured);
    items.push_back(o.build());
  }
  return jl::array_raw(items);
}

void PollObscured(bool force) {
  std::string cur = ComputeObscuredJson();
  if (!force && g_havePrevObscured && cur == g_prevObscuredJson) return;
  g_havePrevObscured = true;
  g_prevObscuredJson = cur;
  jl::Obj e;
  e.str("event", "obscured").raw("monitors", cur);
  Emit(e);
}

// ---- shutdown -----------------------------------------------------------------
void ShutdownAndExit() {
  if (g_quitting) return;
  g_quitting = true;
  g_layer.DetachAll();
  if (g_wnd) WTSUnRegisterSessionNotification(g_wnd);
  if (g_doneEvent) SetEvent(g_doneEvent);
  PostQuitMessage(0);
}

// ---- explorer restart ---------------------------------------------------------
void DoReattach() {
  std::vector<HWND> ok, lost;
  g_layer.Reattach(ok, lost);
  std::vector<std::string> a, b;
  for (auto h : ok) a.push_back(HwndToString(h));
  for (auto h : lost) b.push_back(HwndToString(h));
  jl::Obj e;
  e.str("event", "reattached").raw("hwnds", jl::array_of_strings(a)).raw("lost", jl::array_of_strings(b));
  Emit(e);
  PollObscured(true);
}

void OnExplorerRestarted() {
  Emit(jl::Obj().str("event", "explorer-restarted"));
  g_rediscoverTries = 0;
  if (g_layer.Discover()) {
    DoReattach();
  } else {
    // Explorer may still be building its desktop: retry for ~5 s, then report whatever is left.
    SetTimer(g_wnd, TIMER_REDISCOVER, 500, nullptr);
  }
}

// ---- command handling ---------------------------------------------------------
bool GetHwnd(const jl::Object& o, HWND& out, std::string& err) {
  auto it = o.find("hwnd");
  if (it == o.end()) { err = "missing hwnd"; return false; }
  unsigned long long v = 0;
  if (it->second.type == jl::Type::String) {
    const std::string& s = it->second.str;
    if (s.empty() || s.size() > 20) { err = "invalid hwnd"; return false; }
    for (char c : s) if (c < '0' || c > '9') { err = "invalid hwnd"; return false; }
    v = std::strtoull(s.c_str(), nullptr, 10);
  } else if (it->second.type == jl::Type::Number && it->second.num >= 0 && it->second.num < 9007199254740992.0) {
    v = static_cast<unsigned long long>(it->second.num);
  } else {
    err = "invalid hwnd";
    return false;
  }
  if (v == 0 || v > static_cast<unsigned long long>(UINTPTR_MAX)) { err = "invalid hwnd"; return false; }
  out = reinterpret_cast<HWND>(static_cast<uintptr_t>(v));
  return true;
}

bool GetRect(const jl::Object& o, int& x, int& y, int& w, int& h, std::string& err) {
  double d[4];
  const char* k[4] = {"x", "y", "w", "h"};
  for (int i = 0; i < 4; ++i) {
    if (!jl::get_number(o, k[i], d[i])) { err = std::string("missing or non-numeric ") + k[i]; return false; }
    if (d[i] < -1000000 || d[i] > 1000000) { err = std::string("out of range: ") + k[i]; return false; }
  }
  x = static_cast<int>(d[0]); y = static_cast<int>(d[1]); w = static_cast<int>(d[2]); h = static_cast<int>(d[3]);
  if (w <= 0 || h <= 0) { err = "w and h must be positive"; return false; }
  return true;
}

bool Handle(const jl::Object& o, const std::string& cmd, jl::Obj& extra, std::string& err) {
  if (cmd == "query") {
    extra.num("build", static_cast<int64_t>(g_build))
        .str("progman", HwndToString(g_layer.progman()))
        .str("workerw", HwndToString(g_layer.workerw()))
        .str("mode", ModeName(g_layer.mode()));
    return true;
  }
  if (cmd == "attach" || cmd == "move") {
    HWND h; int x, y, w, ht;
    if (!GetHwnd(o, h, err) || !GetRect(o, x, y, w, ht, err)) return false;
    err = cmd == "attach" ? g_layer.Attach(h, x, y, w, ht) : g_layer.Move(h, x, y, w, ht);
    return err.empty();
  }
  if (cmd == "detach") {
    HWND h;
    if (!GetHwnd(o, h, err)) return false;
    err = g_layer.Detach(h);
    return err.empty();
  }
  if (cmd == "get-wallpaper") {
    extra.str("path", GetWallpaperPath());
    return true;
  }
  if (cmd == "set-wallpaper") {
    std::string p;
    if (!jl::get_string(o, "path", p)) { err = "missing path"; return false; }
    std::wstring wp;
    if (!Utf8ToWide(p, wp)) { err = "path is not valid UTF-8"; return false; }
    if (!SetWallpaperPath(wp)) { err = "SystemParametersInfo failed (error " + std::to_string(GetLastError()) + ")"; return false; }
    return true;
  }
  if (cmd == "quit") {
    return true;  // shutdown happens after the reply is written
  }
  err = "unknown cmd";
  return false;
}

void OnCommandLine(const std::string& line) {
  jl::Object o;
  std::string perr;
  if (!jl::parse_object(line, o, perr)) {
    WriteLine(jl::Obj().boolean("ok", false).str("error", "invalid JSON: " + perr).build());
    return;
  }
  jl::Obj resp;
  double idv;
  if (jl::get_number(o, "id", idv)) resp.num("id", static_cast<int64_t>(idv));
  std::string cmd, err;
  jl::Obj extra;
  bool ok = false;
  if (!jl::get_string(o, "cmd", cmd)) err = "missing cmd";
  else ok = Handle(o, cmd, extra, err);
  resp.boolean("ok", ok);
  if (!ok) resp.str("error", err.empty() ? "failed" : err);
  else resp.merge(extra);
  WriteLine(resp.build());
  if (ok && cmd == "quit") ShutdownAndExit();
}

// ---- window proc --------------------------------------------------------------
LRESULT CALLBACK WndProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (g_taskbarCreated && m == g_taskbarCreated) {
    OnExplorerRestarted();
    return 0;
  }
  switch (m) {
    case WM_APP_CMD: {
      std::string* s = reinterpret_cast<std::string*>(l);
      if (s) {
        if (!g_quitting) OnCommandLine(*s);
        delete s;
      }
      return 0;
    }
    case WM_APP_EOF:
    case WM_APP_QUIT:
      Log(m == WM_APP_EOF ? "stdin closed, exiting" : "console control event, exiting");
      ShutdownAndExit();
      return 0;
    case WM_TIMER:
      if (w == TIMER_POLL) {
        if (!g_quitting) PollObscured(false);
      } else if (w == TIMER_REDISCOVER) {
        ++g_rediscoverTries;
        if (g_layer.Discover() || g_rediscoverTries >= 10) {
          KillTimer(h, TIMER_REDISCOVER);
          DoReattach();
        }
      }
      return 0;
    case WM_DISPLAYCHANGE:
    case WM_DPICHANGED:
      Emit(jl::Obj().str("event", "display-changed"));
      return 0;
    case WM_WTSSESSION_CHANGE:
      if (w == WTS_SESSION_LOCK) Emit(jl::Obj().str("event", "session").str("state", "lock"));
      else if (w == WTS_SESSION_UNLOCK) Emit(jl::Obj().str("event", "session").str("state", "unlock"));
      return 0;
    case WM_QUERYENDSESSION:
      return TRUE;  // never veto; cleanup happens in WM_ENDSESSION once it is certain
    case WM_ENDSESSION:
      if (w) ShutdownAndExit();
      return 0;
    default:
      return DefWindowProcW(h, m, w, l);
  }
}

// ---- stdin reader thread --------------------------------------------------------
DWORD WINAPI ReaderThread(LPVOID) {
  HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
  std::string buf;
  bool discarding = false;
  char chunk[4096];
  const size_t kMaxLine = 1 << 20;
  if (!in || in == INVALID_HANDLE_VALUE) {
    PostMessageW(g_wnd, WM_APP_EOF, 0, 0);
    return 0;
  }
  while (true) {
    DWORD n = 0;
    if (!ReadFile(in, chunk, sizeof chunk, &n, nullptr) || n == 0) break;
    for (DWORD i = 0; i < n; ++i) {
      char c = chunk[i];
      if (c == '\n') {
        if (!buf.empty() && buf.back() == '\r') buf.pop_back();
        if (!discarding && !buf.empty()) {
          auto* s = new std::string(std::move(buf));
          if (!PostMessageW(g_wnd, WM_APP_CMD, 0, reinterpret_cast<LPARAM>(s))) delete s;
        }
        buf.clear();
        discarding = false;
      } else if (!discarding) {
        buf += c;
        if (buf.size() > kMaxLine) { Log("stdin line too long, discarding"); buf.clear(); discarding = true; }
      }
    }
  }
  PostMessageW(g_wnd, WM_APP_EOF, 0, 0);
  return 0;
}

BOOL WINAPI ConsoleHandler(DWORD) {
  if (g_wnd && !g_quitting) {
    PostMessageW(g_wnd, WM_APP_QUIT, 0, 0);
    if (g_doneEvent) WaitForSingleObject(g_doneEvent, 3000);
  }
  return TRUE;
}

// ---- CLI --------------------------------------------------------------------------
// A GUI-subsystem exe has no console; attach to the parent's so --version prints in cmd.exe.
void PrintCli(const std::string& s) {
  HANDLE o = GetStdHandle(STD_OUTPUT_HANDLE);
  if (!o || o == INVALID_HANDLE_VALUE) {
    if (AttachConsole(ATTACH_PARENT_PROCESS)) {
      o = CreateFileW(L"CONOUT$", GENERIC_WRITE, FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, 0, nullptr);
    }
  }
  WriteAll(o, s);
}

int RunRestore(const std::wstring& file) {
  HANDLE f = CreateFileW(file.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) { Log("restore: file not found, nothing to do"); return 0; }
  std::string data;
  char c[4096];
  DWORD n;
  while (ReadFile(f, c, sizeof c, &n, nullptr) && n) data.append(c, n);
  CloseHandle(f);
  if (data.size() >= 3 && static_cast<unsigned char>(data[0]) == 0xEF && static_cast<unsigned char>(data[1]) == 0xBB && static_cast<unsigned char>(data[2]) == 0xBF) data.erase(0, 3);
  size_t nl = data.find_first_of("\r\n");  // first line only
  if (nl != std::string::npos) data.resize(nl);
  while (!data.empty() && (data.back() == ' ' || data.back() == '\t')) data.pop_back();
  std::wstring wp;
  if (!Utf8ToWide(data, wp)) { Log("restore: file is not valid UTF-8"); return 1; }
  if (!SetWallpaperPath(wp)) { Log("restore: SystemParametersInfo failed"); return 1; }
  return 0;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE, PWSTR, int) {
  int argc = 0;
  LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  if (argv && argc >= 2) {
    std::wstring a = argv[1];
    if (a == L"--version") { PrintCli(std::string("ascii-live-wallpaper-host ") + HOST_VERSION + "\n"); return 0; }
    if (a == L"--restore") {
      if (argc < 3) { Log("usage: --restore <file>"); return 2; }
      return RunRestore(argv[2]);
    }
  }

  InitializeCriticalSection(&g_outLock);
  SetDpiAwareness();
  g_doneEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  g_build = GetWindowsBuildNumber();

  WNDCLASSEXW wc{};
  wc.cbSize = sizeof wc;
  wc.lpfnWndProc = WndProc;
  wc.hInstance = hInst;
  wc.lpszClassName = kWndClass;
  if (!RegisterClassExW(&wc)) { Log("RegisterClassEx failed"); return 1; }
  // Hidden TOP-LEVEL window (not HWND_MESSAGE): message-only windows do not receive the
  // TaskbarCreated / WM_DISPLAYCHANGE broadcasts. It is never shown.
  g_wnd = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, kWndClass, L"ASCII LIVE wallpaper host", WS_POPUP, 0, 0, 0, 0, nullptr, nullptr, hInst, nullptr);
  if (!g_wnd) { Log("CreateWindowEx failed"); return 1; }
  g_taskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");
  WTSRegisterSessionNotification(g_wnd, NOTIFY_FOR_THIS_SESSION);
  SetConsoleCtrlHandler(ConsoleHandler, TRUE);

  bool found = g_layer.Discover();
  if (!found) Log("wallpaper layer not found at startup (attach will fail until explorer-restarted/rediscovery)");
  Emit(jl::Obj().str("event", "ready").num("build", static_cast<int64_t>(g_build)).str("mode", ModeName(g_layer.mode())));
  PollObscured(true);
  SetTimer(g_wnd, TIMER_POLL, 1000, nullptr);

  HANDLE th = CreateThread(nullptr, 0, ReaderThread, nullptr, 0, nullptr);
  if (th) CloseHandle(th);

  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  g_layer.DetachAll();  // idempotent safety net
  return 0;
}

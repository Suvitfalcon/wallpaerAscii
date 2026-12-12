#include "wallpaper_layer.h"

#include <cstdio>
#include <cstring>

namespace {

struct RtlOsVersionInfoW {
  ULONG dwOSVersionInfoSize, dwMajorVersion, dwMinorVersion, dwBuildNumber, dwPlatformId;
  WCHAR szCSDVersion[128];
};

struct FindCtx {
  HWND host = nullptr;
  HWND workerw = nullptr;
};

BOOL CALLBACK EnumFindDefViewHost(HWND hwnd, LPARAM lp) {
  auto* c = reinterpret_cast<FindCtx*>(lp);
  HWND dv = FindWindowExW(hwnd, nullptr, L"SHELLDLL_DefView", nullptr);
  if (dv) {
    // Classic layout: the WorkerW that paints the wallpaper is the NEXT top-level sibling.
    HWND ww = FindWindowExW(nullptr, hwnd, L"WorkerW", nullptr);
    if (ww) {
      c->host = hwnd;
      c->workerw = ww;
      return FALSE;
    }
  }
  return TRUE;
}

}  // namespace

unsigned long GetWindowsBuildNumber() {
  HMODULE nt = GetModuleHandleW(L"ntdll.dll");
  if (!nt) return 0;
  using Fn = LONG(WINAPI*)(RtlOsVersionInfoW*);
  auto fn = reinterpret_cast<Fn>(reinterpret_cast<void*>(GetProcAddress(nt, "RtlGetVersion")));
  if (!fn) return 0;
  RtlOsVersionInfoW vi;
  std::memset(&vi, 0, sizeof vi);
  vi.dwOSVersionInfoSize = sizeof vi;
  if (fn(&vi) != 0) return 0;
  return vi.dwBuildNumber;
}

// ---- VERSION POLICY (adjust here) ------------------------------------------
// Windows 10 and Windows 11 < 24H2 : classic WorkerW sibling layout.
// Windows 11 24H2+ (build >= 26100): DefView and a WorkerW are children of Progman.
LayerMode PreferredModeForBuild(unsigned long build) {
  return build >= 26100 ? LayerMode::ProgmanChild : LayerMode::Classic;
}

const char* ModeName(LayerMode m) { return m == LayerMode::Classic ? "classic" : "progman-child"; }

bool IsShellClassName(const wchar_t* c) {
  static const wchar_t* k[] = {L"Progman", L"WorkerW", L"Shell_TrayWnd", L"Shell_SecondaryTrayWnd",
                               L"SHELLDLL_DefView", L"Windows.UI.Core.CoreWindow", L"SysListView32",
                               L"#32769"};
  for (auto* s : k)
    if (wcscmp(c, s) == 0) return true;
  return false;
}

std::string HwndToString(HWND h) { return std::to_string(static_cast<unsigned long long>(reinterpret_cast<uintptr_t>(h))); }

bool WallpaperLayer::TryClassic() {
  FindCtx c;
  EnumWindows(EnumFindDefViewHost, reinterpret_cast<LPARAM>(&c));
  if (!c.workerw) return false;
  workerw_ = c.workerw;
  defview_ = FindWindowExW(c.host, nullptr, L"SHELLDLL_DefView", nullptr);
  parent_ = c.workerw;
  mode_ = LayerMode::Classic;
  return true;
}

bool WallpaperLayer::TryProgmanChild() {
  if (!progman_) return false;
  HWND dv = FindWindowExW(progman_, nullptr, L"SHELLDLL_DefView", nullptr);
  if (!dv) return false;  // we need it as the z-order anchor
  defview_ = dv;
  workerw_ = FindWindowExW(progman_, nullptr, L"WorkerW", nullptr);  // may be null; not required
  parent_ = progman_;
  mode_ = LayerMode::ProgmanChild;
  return true;
}

bool WallpaperLayer::Discover() {
  progman_ = FindWindowW(L"Progman", nullptr);
  workerw_ = defview_ = parent_ = nullptr;
  if (!progman_) return false;
  DWORD_PTR res = 0;
  SendMessageTimeoutW(progman_, 0x052C, 0xD, 0x1, SMTO_NORMAL, 1000, &res);
  SendMessageTimeoutW(progman_, 0x052C, 0, 0, SMTO_NORMAL, 1000, &res);

  LayerMode pref = PreferredModeForBuild(GetWindowsBuildNumber());
  bool ok;
  if (pref == LayerMode::Classic) ok = TryClassic() || TryProgmanChild();
  else ok = TryProgmanChild() || TryClassic();
  if (!ok) {
    mode_ = pref;
    parent_ = nullptr;
  }
  return ok;
}

bool WallpaperLayer::ApplyParentAndPlace(Attachment& a, bool restyle) {
  if (!parent_) return false;
  HWND h = a.hwnd;
  if (GetParent(h) != parent_) SetParent(h, parent_);  // SetParent does not change WS_CHILD/WS_POPUP
  if (restyle) {
    LONG_PTR st = a.origStyle;
    st &= ~static_cast<LONG_PTR>(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX |
                                 WS_MAXIMIZEBOX | WS_BORDER | WS_DLGFRAME | WS_MINIMIZE | WS_MAXIMIZE);
    st |= WS_CHILD | WS_VISIBLE;
    LONG_PTR ex = a.origExStyle;
    ex &= ~static_cast<LONG_PTR>(WS_EX_APPWINDOW | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_DLGMODALFRAME |
                                 WS_EX_STATICEDGE | WS_EX_TOPMOST);
    ex |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
    SetWindowLongPtrW(h, GWL_STYLE, st);
    SetWindowLongPtrW(h, GWL_EXSTYLE, ex);
  }
  POINT pt{a.x, a.y};
  ScreenToClient(parent_, &pt);  // screen (virtual-desktop physical px) -> parent client coords
  // Classic: bottom of the WorkerW's children. Progman-child: directly below DefView
  // (so above the wallpaper WorkerW but below the icons).
  HWND after = (mode_ == LayerMode::ProgmanChild && defview_) ? defview_ : HWND_BOTTOM;
  return SetWindowPos(h, after, pt.x, pt.y, a.w, a.h, SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW) != 0;
}

std::string WallpaperLayer::Attach(HWND hwnd, int x, int y, int w, int h) {
  if (!hwnd || !IsWindow(hwnd)) return "invalid hwnd";
  if (w <= 0 || h <= 0) return "invalid size";
  if (!parent_) return "wallpaper layer not available";
  if (hwnd == progman_ || hwnd == workerw_ || hwnd == defview_ || hwnd == parent_) return "refusing to attach a shell window";
  wchar_t cls[256];
  GetClassNameW(hwnd, cls, 256);
  if (IsShellClassName(cls)) return "refusing to attach a shell window";
  DWORD pid = 0, shellPid = 0;
  GetWindowThreadProcessId(hwnd, &pid);
  if (HWND sh = GetShellWindow()) GetWindowThreadProcessId(sh, &shellPid);
  if (shellPid && pid == shellPid) return "refusing to attach a window owned by the shell process";

  auto key = reinterpret_cast<uintptr_t>(hwnd);
  auto it = att_.find(key);
  if (it != att_.end()) return Move(hwnd, x, y, w, h);

  Attachment a;
  a.hwnd = hwnd;
  a.origStyle = GetWindowLongPtrW(hwnd, GWL_STYLE);
  a.origExStyle = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
  a.origParent = GetParent(hwnd);
  GetWindowRect(hwnd, &a.origRect);
  a.x = x; a.y = y; a.w = w; a.h = h;
  if (!ApplyParentAndPlace(a, true)) {
    RestoreWindow(a);
    return "SetWindowPos failed (error " + std::to_string(GetLastError()) + ")";
  }
  att_[key] = a;
  return "";
}

std::string WallpaperLayer::Move(HWND hwnd, int x, int y, int w, int h) {
  auto it = att_.find(reinterpret_cast<uintptr_t>(hwnd));
  if (it == att_.end()) return "window is not attached";
  if (!IsWindow(hwnd)) { att_.erase(it); return "window no longer exists"; }
  if (w <= 0 || h <= 0) return "invalid size";
  Attachment& a = it->second;
  a.x = x; a.y = y; a.w = w; a.h = h;
  if (!ApplyParentAndPlace(a, false)) return "SetWindowPos failed (error " + std::to_string(GetLastError()) + ")";
  return "";
}

void WallpaperLayer::RestoreWindow(Attachment& a) {
  HWND h = a.hwnd;
  if (!IsWindow(h)) return;
  ShowWindow(h, SW_HIDE);
  SetParent(h, a.origParent);  // nullptr => top-level
  LONG_PTR st = a.origStyle & ~static_cast<LONG_PTR>(WS_VISIBLE);  // stay hidden
  SetWindowLongPtrW(h, GWL_STYLE, st);
  SetWindowLongPtrW(h, GWL_EXSTYLE, a.origExStyle);
  SetWindowPos(h, nullptr, a.origRect.left, a.origRect.top, a.origRect.right - a.origRect.left,
               a.origRect.bottom - a.origRect.top, SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_HIDEWINDOW);
}

std::string WallpaperLayer::Detach(HWND hwnd) {
  auto it = att_.find(reinterpret_cast<uintptr_t>(hwnd));
  if (it == att_.end()) return "window is not attached";
  RestoreWindow(it->second);
  att_.erase(it);
  return "";
}

void WallpaperLayer::DetachAll() {
  for (auto& kv : att_) RestoreWindow(kv.second);
  att_.clear();
}

void WallpaperLayer::Reattach(std::vector<HWND>& survivors, std::vector<HWND>& lost) {
  for (auto it = att_.begin(); it != att_.end();) {
    Attachment& a = it->second;
    if (!IsWindow(a.hwnd)) {
      lost.push_back(a.hwnd);
      it = att_.erase(it);
      continue;
    }
    if (ApplyParentAndPlace(a, false)) {
      survivors.push_back(a.hwnd);
      ++it;
    } else {
      lost.push_back(a.hwnd);
      it = att_.erase(it);
    }
  }
}

// wallpaper_layer.h - Progman/WorkerW discovery and re-parenting of windows we are given.
// All functions must be called from the main (message-loop) thread.
#pragma once
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>

#include <map>
#include <string>
#include <vector>

enum class LayerMode { Classic, ProgmanChild };

// Wrap of the version policy so it is easy to adjust. Windows 11 24H2 is build 26100.
// Returns the mode we try FIRST; the other one is tried as a fallback.
LayerMode PreferredModeForBuild(unsigned long build);
unsigned long GetWindowsBuildNumber();  // via ntdll!RtlGetVersion (0 if unavailable)
const char* ModeName(LayerMode m);
bool IsShellClassName(const wchar_t* cls);
std::string HwndToString(HWND h);

struct Attachment {
  HWND hwnd = nullptr;
  LONG_PTR origStyle = 0, origExStyle = 0;
  HWND origParent = nullptr;  // GetParent() before attach (owner for top-level popups; usually null)
  RECT origRect{};            // screen rect before attach
  int x = 0, y = 0, w = 0, h = 0;  // last requested screen rect (physical px)
};

class WallpaperLayer {
 public:
  // Sends 0x052C to Progman and locates the parent to use. Returns true if a usable parent exists.
  bool Discover();

  LayerMode mode() const { return mode_; }
  HWND progman() const { return progman_; }
  HWND workerw() const { return workerw_; }
  HWND defview() const { return defview_; }
  HWND parent() const { return parent_; }

  // Each returns an empty string on success, else an error message.
  std::string Attach(HWND hwnd, int x, int y, int w, int h);
  std::string Move(HWND hwnd, int x, int y, int w, int h);
  std::string Detach(HWND hwnd);
  void DetachAll();
  // After shell restart / rediscovery: re-parents survivors, drops destroyed windows.
  void Reattach(std::vector<HWND>& survivors, std::vector<HWND>& lost);

  bool IsAttached(HWND h) const { return att_.count(reinterpret_cast<uintptr_t>(h)) != 0; }
  size_t Count() const { return att_.size(); }

 private:
  bool TryClassic();
  bool TryProgmanChild();
  bool ApplyParentAndPlace(Attachment& a, bool restyle);
  void RestoreWindow(Attachment& a);

  LayerMode mode_ = LayerMode::Classic;
  HWND progman_ = nullptr, workerw_ = nullptr, defview_ = nullptr, parent_ = nullptr;
  std::map<uintptr_t, Attachment> att_;
};

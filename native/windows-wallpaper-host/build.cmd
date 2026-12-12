@echo off
rem Builds build\ascii-live-wallpaper-host.exe. Tries MSVC (Developer prompt) then MinGW g++.
setlocal
cd /d "%~dp0"
if not exist build mkdir build
set SRC=src\main.cpp src\wallpaper_layer.cpp

where cl >nul 2>nul
if %errorlevel%==0 (
  echo Using MSVC cl
  cl /nologo /std:c++17 /O2 /EHsc /W3 /DUNICODE /D_UNICODE %SRC% /Fo:build\ /Fe:build\ascii-live-wallpaper-host.exe /link /SUBSYSTEM:WINDOWS ole32.lib user32.lib gdi32.lib dwmapi.lib shell32.lib wtsapi32.lib advapi32.lib
  goto :done
)
where g++ >nul 2>nul
if %errorlevel%==0 (
  echo Using MinGW g++
  g++ -std=c++17 -O2 -municode -mwindows -DUNICODE -D_UNICODE %SRC% -o build\ascii-live-wallpaper-host.exe -static -lole32 -luser32 -lgdi32 -ldwmapi -lshell32 -lwtsapi32 -ladvapi32
  goto :done
)
echo ERROR: neither cl nor g++ found on PATH. Open a "Developer Command Prompt for VS" or install MinGW-w64.
exit /b 1

:done
if errorlevel 1 (echo BUILD FAILED & exit /b 1)
echo Built build\ascii-live-wallpaper-host.exe
exit /b 0

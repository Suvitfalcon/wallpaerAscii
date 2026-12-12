cmake_minimum_required(VERSION 3.15)
project(ascii_live_wallpaper_host CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# WIN32 => GUI subsystem (wWinMain): no console window ever flashes, and stdin/stdout/stderr
# pipes inherited from Node's child_process.spawn still work (we use raw ReadFile/WriteFile).
add_executable(ascii-live-wallpaper-host WIN32 src/main.cpp src/wallpaper_layer.cpp)
target_compile_definitions(ascii-live-wallpaper-host PRIVATE UNICODE _UNICODE)
target_link_libraries(ascii-live-wallpaper-host PRIVATE ole32 user32 gdi32 dwmapi shell32 wtsapi32 advapi32)
if(MINGW)
  target_link_options(ascii-live-wallpaper-host PRIVATE -municode -static)
endif()
set_target_properties(ascii-live-wallpaper-host PROPERTIES RUNTIME_OUTPUT_DIRECTORY ${CMAKE_SOURCE_DIR}/build)

add_executable(json_lite_test EXCLUDE_FROM_ALL tests/json_lite_test.cpp)

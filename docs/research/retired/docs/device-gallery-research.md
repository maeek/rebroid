# Device gallery research

## Gallery layout

Glenn Catteeuw’s *oona* explores browsing images along a single horizontal axis. Rizky Audymas’s *Multi Device Screen Mockup* documents different screen proportions for its phone, tablet and desktop. Rebroid uses one continuously scrolling horizontal row. Each screen keeps its proportions within a shared display height. Its name and connection state sit below the frame, leaving the full screen available for a preview. [Horizontal Scroll Gallery](https://dribbble.com/shots/11648922-oona-Horizontal-Scroll-Gallery) · [Multi Device Screen Mockup](https://dribbble.com/shots/23873954-Multi-Device-Screen-Mockup)

Each device is a focusable link. Tabbing to another device brings it into view, and touch and trackpad users can scroll the row directly.

## Android display geometry

On Android versions that support it, `adb -s SERIAL shell cmd display get-displays` reports each display separately. For a primary-screen preview, select display ID 0 and read the `real WIDTH x HEIGHT` pair from its current `DisplayInfo`. Android prints the logical width and height in that field, and those dimensions already reflect rotation. Use their ratio directly. [AOSP display shell command](https://android.googlesource.com/platform/frameworks/base/+/master/services/core/java/com/android/server/display/DisplayManagerShellCommand.java) · [AOSP DisplayInfo](https://android.googlesource.com/platform/frameworks/base/+/1016c8a3823fe3ab1147852e64d9409afb391556/core/java/android/view/DisplayInfo.java) · [AOSP Display](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android17-release/core/java/android/view/Display.java)

`adb shell wm size` reports the initial display size and any configured override. Either can differ from the current on-screen dimensions after rotation. When rendering an existing screenshot, use that image’s intrinsic width and height so the frame matches the captured orientation. Android documents `adb exec-out screencap -p` for obtaining a PNG when checking a device manually. [AOSP window manager shell command](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/wm/WindowManagerShellCommand.java) · [Android screenshot documentation](https://developer.android.com/tools/adb#screencap)

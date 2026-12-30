# Third-party notices

Rebroid source and container images depend on third-party projects whose licenses remain their own.
This file records the sidecar artifacts that are downloaded or bundled directly; dependency lockfiles remain the authoritative version inventory.

## Optional Google Play images

Rebroid ships build tools and package checksums.
The optional builder fetches proprietary Google components on the operator's host from [Android-Generic for Android 16](https://gitlab.com/android-generic/vendor_gapps/-/tree/dev/baklava) or [MindTheGapps for Android 13–15](https://gitlab.com/MindTheGapps/vendor_gapps).
The [Android-Generic license](https://gitlab.com/android-generic/vendor_gapps/-/blob/dev/baklava/LICENSE) distinguishes build tooling from proprietary files.
Google components remain subject to their own terms.

## Display sidecar

- **scrcpy 5.2**, Copyright Genymobile and contributors, Apache License 2.0.
  The build verifies the official `linux-x86_64` release archive with SHA-256 `b5a13b73dd82d39dd2816b68e28c2f1ef8944d116b29b21b7f0ffd4cda174a9d` and copies its Android server into the runtime image.
  [Source and license](https://github.com/Genymobile/scrcpy)
- **Pion WebRTC**, Copyright Pion contributors, MIT License.
  It is compiled from the versions recorded in `apps/display-sidecar/webrtc-bridge/go.sum`.
  Source and license: <https://github.com/pion/webrtc>.
- **Android Debug Bridge**, copied from the verified scrcpy release archive above and subject to the Android Open Source Project licenses.
  Source: <https://android.googlesource.com/platform/packages/modules/adb/>.

## Consoles of virtual machines

The app and host-agent images hold `rebroid-screen-encoder` and `rebroid-sound-encoder`, built from `packages/libvirt-adapter/screen-encoder`.

- **FFmpeg 9.1** (libavcodec, libavutil and libswscale), Copyright the FFmpeg developers.
  Built with `--enable-gpl`, so GNU General Public License 2.0 or later.
  The build verifies the official release archive with SHA-256 `1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433`, changes nothing in it, and links the parts chosen in `build-ffmpeg.sh` into the program.
  [Source and license](https://ffmpeg.org/)
- **x264**, Copyright x264 project, GNU General Public License 2.0 or later, from the Alpine package `x264-libs`.
  [Source and license](https://code.videolan.org/videolan/x264)
- **libopus**, Copyright Xiph.Org and contributors, BSD 3-Clause License, from the Alpine package `opus`.
  [Source and license](https://opus-codec.org/)
- **libva**, the **Intel media driver** and **Mesa**, MIT and similar licenses, with **LLVM** under Apache License 2.0 with LLVM exceptions, from Alpine packages.
  [Package sources](https://gitlab.alpinelinux.org/alpine/aports)

H.264 is covered by patents in some countries.
`VM_CONSOLE_VIDEO=off` turns the encoder off.

## Container screens

- **Selkies 2.3.1** web client, Copyright the Selkies contributors, Mozilla Public License 2.0.
  The build verifies the official release archive `selkies-2.3.1.tar.gz` with SHA-256 `b253093c104fa392b4370ae271e067bb574dc3479a60d3c72ca86168b7f52edb` and copies the files listed in `deploy/stream-client/client-files.txt`, unchanged and with their license, into the app image.
  [Source and license](https://github.com/selkies-project/selkies)
- **libopus**, built to WebAssembly in the same archive.
  Its license and notices are copied beside it, in `codecs/libopus-wasm`.

## OCR sidecar

- **PaddleOCR** and **PaddlePaddle**, Copyright PaddlePaddle Authors, Apache License 2.0.
  Runtime versions are pinned in `apps/ocr-sidecar/requirements-runtime.txt`.
  The image removes PaddlePaddle's development headers and OpenVINO CPU plugin and strips unused native symbols.
  [PaddleOCR source and license](https://github.com/PaddlePaddle/PaddleOCR) · [PaddlePaddle source and license](https://github.com/PaddlePaddle/Paddle)
- **OpenCV** is installed through `opencv-contrib-python-headless`.
  The build repacks PaddleOCR, imgaug, Albumentations, and albucore with dependency metadata that selects this wheel.
  Each repacked wheel retains its upstream code and license files.
  [OpenCV wheel source and license](https://github.com/opencv/opencv-python)
- Pillow, NumPy, FastAPI, Uvicorn, and their transitive dependencies are installed from the pinned requirements files and retain their respective licenses.

## Keyboard layout tables

The generated files in `packages/rfb/src/keyboard/layouts/` derive from data of the X.Org project.
`packages/rfb/scripts/generate-keyboard-layouts.mts` reads the sources from a path you give it; they are not in the repository.

- **xkeyboard-config 2.48**, Copyright the xkeyboard-config contributors (the holders are listed in its `COPYING`), MIT-style license that allows copying, modification and distribution with the notice kept.
  The generator reads the symbol files of the default `us`, `gb`, `de`, `fr`, `es`, `it`, `pl`, `se` and `ch` layouts.
  [Source and license](https://gitlab.freedesktop.org/xkeyboard-config/xkeyboard-config)
- **xorgproto 2026.1** `keysymdef.h` (keysym names and their Unicode values), Copyright The Open Group, MIT-style license in the file header.
  [Source and license](https://gitlab.freedesktop.org/xorg/proto/xorgproto)
- **libX11 1.8.14** `nls/en_US.UTF-8/Compose.pre` (the dead-key compositions), Copyright the X.Org Foundation and contributors, under the licenses in its `COPYING`.
  [Source and license](https://gitlab.freedesktop.org/xorg/lib/libx11)

Rebroid itself is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE).
The production npm dependencies (`pnpm licenses list --prod`) use MIT, Apache-2.0, ISC, BSD, BlueOak-1.0.0, 0BSD, CC0-1.0, Unlicense, Python-2.0, MPL-2.0 or Apache-2.0, CC-BY-4.0 and LGPL-3.0-or-later (libvips through sharp) licenses, all compatible with it.
Recheck when adding dependencies, and review model-file provenance for the selected OCR language before distributing OCR models.

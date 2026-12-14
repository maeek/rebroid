# Third-party notices

Rebroid source and container images depend on third-party projects whose licenses remain their own. This file records the sidecar artifacts that are downloaded or bundled directly; dependency lockfiles remain the authoritative version inventory.

## Optional Google Play images

Rebroid ships build tools and package checksums. The optional builder fetches proprietary Google components on the operator's host from [Android-Generic for Android 16](https://gitlab.com/android-generic/vendor_gapps/-/tree/dev/baklava) or [MindTheGapps for Android 13–15](https://gitlab.com/MindTheGapps/vendor_gapps). The [Android-Generic license](https://gitlab.com/android-generic/vendor_gapps/-/blob/dev/baklava/LICENSE) distinguishes build tooling from proprietary files. Google components remain subject to their own terms.

## Display sidecar

- **scrcpy 5.0.1**, Copyright Genymobile and contributors, Apache License 2.0. The build verifies the official `linux-x86_64` release archive with SHA-256 `9f969d30cc574816077edecda65719c1c70b0aee1df1ba5fa00779ac07b8fd6e` and copies its Android server into the runtime image. [Source and license](https://github.com/Genymobile/scrcpy)
- **Pion WebRTC**, Copyright Pion contributors, MIT License. It is compiled from the versions recorded in `apps/display-sidecar/webrtc-bridge/go.sum`. Source and license: <https://github.com/pion/webrtc>.
- **Android Debug Bridge**, copied from the verified scrcpy release archive above and subject to the Android Open Source Project licenses. Source: <https://android.googlesource.com/platform/packages/modules/adb/>.

## OCR sidecar

- **PaddleOCR** and **PaddlePaddle**, Copyright PaddlePaddle Authors, Apache License 2.0. Runtime versions are pinned in `apps/ocr-sidecar/requirements-runtime.txt`. The image removes PaddlePaddle's development headers and OpenVINO CPU plugin and strips unused native symbols. [PaddleOCR source and license](https://github.com/PaddlePaddle/PaddleOCR) · [PaddlePaddle source and license](https://github.com/PaddlePaddle/Paddle)
- **OpenCV** is installed through `opencv-contrib-python-headless`. The build repacks PaddleOCR, imgaug, Albumentations, and albucore with dependency metadata that selects this wheel. Each repacked wheel retains its upstream code and license files. [OpenCV wheel source and license](https://github.com/opencv/opencv-python)
- Pillow, NumPy, FastAPI, Uvicorn, and their transitive dependencies are installed from the pinned requirements files and retain their respective licenses.

Rebroid itself is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE). The production npm dependencies (`pnpm licenses list --prod`) use MIT, Apache-2.0, ISC, BSD, BlueOak-1.0.0, 0BSD, CC0-1.0, Unlicense, Python-2.0, MPL-2.0 or Apache-2.0, CC-BY-4.0 and LGPL-3.0-or-later (libvips through sharp) licenses, all compatible with it. Recheck when adding dependencies, and review model-file provenance for the selected OCR language before distributing OCR models.

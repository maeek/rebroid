# Third-party notices

Rebroid source and container images depend on third-party projects whose licenses remain their own. This file records the sidecar artifacts that are downloaded or bundled directly; dependency lockfiles remain the authoritative version inventory.

## Display sidecar

- **scrcpy 5.0.1**, Copyright Genymobile and contributors, Apache License 2.0. The build verifies the official `linux-x86_64` release archive with SHA-256 `9f969d30cc574816077edecda65719c1c70b0aee1df1ba5fa00779ac07b8fd6e` and copies its Android server into the runtime image. [Source and license](https://github.com/Genymobile/scrcpy)
- **Pion WebRTC**, Copyright Pion contributors, MIT License. It is compiled from the versions recorded in `apps/display-sidecar/webrtc-bridge/go.sum`. Source and license: <https://github.com/pion/webrtc>.
- **Android Debug Bridge**, copied from the verified scrcpy release archive above and subject to the Android Open Source Project licenses. Source: <https://android.googlesource.com/platform/packages/modules/adb/>.

## OCR sidecar

- **PaddleOCR** and **PaddlePaddle**, Copyright PaddlePaddle Authors, Apache License 2.0. Runtime versions are pinned in `apps/ocr-sidecar/install_runtime.py` and `apps/ocr-sidecar/requirements-runtime.txt`. The image removes PaddlePaddle's development headers and OpenVINO CPU plugin and strips unused native symbols. [PaddleOCR source and license](https://github.com/PaddlePaddle/PaddleOCR) · [PaddlePaddle source and license](https://github.com/PaddlePaddle/Paddle)
- **OpenCV** is installed through `opencv-contrib-python-headless`. The build repacks PaddleOCR, imgaug, Albumentations, and albucore with dependency metadata that selects this wheel. Each repacked wheel retains its upstream code and license files. [OpenCV wheel source and license](https://github.com/opencv/opencv-python)
- Pillow, NumPy, FastAPI, Uvicorn, and their transitive dependencies are installed from the pinned requirements files and retain their respective licenses.

Before public distribution, generate a complete dependency-license report, review model-file provenance for the selected OCR language, and confirm compatibility with the repository license once that license is chosen.

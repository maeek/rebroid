# OCR sidecar

## Development

Use a Python environment for the sidecar, then run from `apps/ocr-sidecar`.
Lightweight tests do not load or download Paddle:

```bash
python3 -m pip install -r requirements-test.txt
python3 -m pytest -q
```

For model integration in a clean Python 3.13 environment, install the runtime and start the API from the same directory:

```bash
python3 install_runtime.py
python3 -m pip check
python3 -m uvicorn main:app --host 127.0.0.1 --port 8100
```

PaddleX checks for `opencv-contrib-python` by distribution name, so `install_runtime.py` installs a
metadata-only package with that name that depends on the pinned headless build. Only the headless build
provides `cv2`, and the image needs no GUI libraries. Models download to `PADDLE_PDX_CACHE_HOME`
(`/app/cache/paddlex` in the image), from Hugging Face first and other PaddleX model hosts as fallbacks.

After readiness succeeds, submit a known image to `/ocr/screenshot` and verify language,
selected preprocessing pass, and detections. Unit tests do not replace this model check.

Build the production image from the repository root using the sidecar directory as the context:

```bash
docker build -t ghcr.io/maeek/rebroid/ocr-sidecar:latest apps/ocr-sidecar
```

When updating Paddle or its dependencies, run the model integration check above and review model provenance before distributing the image. [Third-party notices](../../THIRD_PARTY_NOTICES.md)

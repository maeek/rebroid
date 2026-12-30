# OCR sidecar

Reads text on device screens for workflows and the AI agent, with FastAPI and PaddleOCR.
It is optional.
[Configuration](../../docs/configuration.md#ocr-sidecar) lists its settings, which [`config.py`](ocr_sidecar/config.py) parses.

## Development

Use a Python 3.13 environment and run from `apps/ocr-sidecar`.
The unit tests neither load nor download Paddle:

```bash
python3 -m pip install -r requirements-test.txt
python3 -m pytest -q
```

To test with the models, install the runtime in a clean environment and start the API from the same directory:

```bash
python3 install_runtime.py
python3 -m pip check
python3 -m uvicorn main:app --host 127.0.0.1 --port 8100
```

Once it is ready, send a known image to `/ocr/screenshot` and check the language, the selected preprocessing pass and the detections.
The unit tests do not replace this check.

To use it with `pnpm dev`, set `OCR_SIDECAR_BASE_URL=http://127.0.0.1:8100` in `apps/orchestrator/.env`.

- **`install_runtime.py`** installs a metadata-only `opencv-contrib-python` package that depends on the pinned headless build.
  PaddleX looks for that name, but only the headless build provides `cv2`, so the image needs no GUI libraries.
- **Models** download to `PADDLE_PDX_CACHE_HOME` (`/app/cache/paddlex` in the image), from Hugging Face first and other PaddleX model hosts as fallbacks.

Build the image from the repository root:

```bash
docker build -t ghcr.io/maeek/rebroid/ocr-sidecar:latest apps/ocr-sidecar
```

When you update Paddle or its dependencies, repeat the check with the models, review where the models come from and update the [third-party notices](../../THIRD_PARTY_NOTICES.md).

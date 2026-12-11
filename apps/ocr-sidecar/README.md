# OCR sidecar

## Development

Use a Python environment for the sidecar, then run from `apps/ocr-sidecar`.
Lightweight tests do not load or download Paddle:

```bash
python3 -m pip install -r requirements-test.txt
python3 -m pytest -q
```

For model integration in a clean Python environment, install the runtime and start the API from the same directory:

```bash
python3 -m pip install wheel==0.48.0
python3 install_runtime.py
python3 -m pip check
python3 -m uvicorn main:app --host 127.0.0.1 --port 8100
```

After readiness succeeds, submit a known image to `/ocr/screenshot` and verify language,
selected preprocessing pass, and detections. Unit tests do not replace this model check.

Build the production image from the repository root using the sidecar directory as the context:

```bash
docker build -t localhost/rebroid/ocr-sidecar:local apps/ocr-sidecar
```

When updating Paddle or its dependencies, run the model integration check above and review model provenance before distributing the image. [Third-party notices](../../THIRD_PARTY_NOTICES.md)

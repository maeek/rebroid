from __future__ import annotations

import asyncio
import errno
import logging
import os
import socket
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from math import isfinite
from pathlib import Path
from queue import Queue
from threading import Lock
from traceback import extract_tb
from typing import Any, Literal

import numpy as np
from PIL import Image

from .preprocessing import TextDetection

_LOGGER = logging.getLogger(__name__)
_WARMUP_RETRY_DELAYS = (1, 2)
# Network failures from the model hosts' HTTP clients (requests, httpx and its forks).
_TRANSIENT_ERROR_NAMES = frozenset({"ConnectionError", "Timeout", "TransportError"})
# PaddleOCR picks server-class models for each language by default. The sidecar
# runs on CPU next to interactive work, so use the mobile-class tier of the same
# model family, which keeps the language's recognition alphabet.
MOBILE_MODELS = {
    "PP-OCRv6_medium_det": "PP-OCRv6_small_det",
    "PP-OCRv6_medium_rec": "PP-OCRv6_small_rec",
    "PP-OCRv5_server_det": "PP-OCRv5_mobile_det",
    "PP-OCRv5_server_rec": "PP-OCRv5_mobile_rec",
}


@dataclass(frozen=True)
class RuntimeReadiness:
    state: Literal["initializing", "retrying", "ready", "failed"]
    message: str
    failure_code: str | None = None

    @property
    def ready(self) -> bool:
        return self.state == "ready"


@dataclass(frozen=True)
class _WarmupFailure:
    code: str
    message: str
    retryable: bool = False
    http_status: int | None = None


def _error_chain(error: BaseException) -> Iterator[BaseException]:
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        yield current
        current = current.__cause__ or current.__context__


def _http_status(error: BaseException) -> int | None:
    status = getattr(getattr(error, "response", None), "status_code", None)
    return status if isinstance(status, int) and 100 <= status < 600 else None


def _is_transient_network_error(error: BaseException) -> bool:
    if isinstance(error, (ConnectionError, TimeoutError)):
        return True
    if isinstance(error, socket.gaierror) and error.errno == socket.EAI_AGAIN:
        return True
    return any(
        cls.__name__ in _TRANSIENT_ERROR_NAMES and cls.__module__.split(".", 1)[0] in {"requests", "httpx", "httpx2"}
        for cls in type(error).__mro__
    )


def _warmup_failure(error: Exception) -> _WarmupFailure:
    if isinstance(error, ImportError):
        return _WarmupFailure("ocr_runtime_unavailable", "Paddle runtime could not be loaded.")

    # PaddleX wraps model download failures in untyped Exceptions. The cause
    # chain keeps the HTTP client's error and response.
    chain = list(_error_chain(error))
    if any(
        isinstance(item, PermissionError) or (isinstance(item, OSError) and item.errno == errno.ENOSPC)
        for item in chain
    ):
        return _WarmupFailure("ocr_model_cache_inaccessible", "OCR model cache could not be accessed.")

    http_status = next((status for item in chain if (status := _http_status(item)) is not None), None)
    if any(_is_transient_network_error(item) for item in chain) or (
        http_status is not None and (http_status in (408, 429) or 500 <= http_status < 600)
    ):
        return _WarmupFailure(
            "ocr_model_download_unavailable", "OCR model download is temporarily unavailable.", True, http_status,
        )
    if http_status is not None and http_status >= 400:
        return _WarmupFailure("ocr_model_download_failed", "OCR model download failed.", http_status=http_status)
    return _WarmupFailure("ocr_model_initialization_failed", "OCR model initialization failed.")


class OcrRuntime:
    def __init__(self, language: str, concurrency: int) -> None:
        self.language = language
        self._concurrency = concurrency
        self._lock = Lock()
        self._engines: Queue[Any] | None = None
        self._readiness = RuntimeReadiness("initializing", "OCR model is initializing.")

    @property
    def readiness(self) -> RuntimeReadiness:
        with self._lock:
            return self._readiness

    async def warmup(self) -> None:
        max_attempts = len(_WARMUP_RETRY_DELAYS) + 1
        for attempt in range(1, max_attempts + 1):
            try:
                engines = await asyncio.to_thread(self._initialize_engines)
            except Exception as error:
                failure = _warmup_failure(error)
                retry = failure.retryable and attempt < max_attempts
                frame = extract_tb(error.__traceback__, limit=-1)[0]
                _LOGGER.log(
                    logging.WARNING if retry else logging.ERROR,
                    "OCR warmup attempt %d/%d failed: %s (%s at %s:%d in %s, errno=%s, http_status=%s, retry=%s)",
                    attempt, max_attempts, failure.code, type(error).__name__, Path(frame.filename).name, frame.lineno, frame.name,
                    error.errno if isinstance(error, OSError) else None, failure.http_status, retry,
                )
                with self._lock:
                    self._readiness = RuntimeReadiness(
                        "retrying" if retry else "failed", failure.message, failure.code,
                    )
                if not retry:
                    return
                await asyncio.sleep(_WARMUP_RETRY_DELAYS[attempt - 1])
            else:
                with self._lock:
                    self._engines = engines
                    self._readiness = RuntimeReadiness("ready", "OCR model is ready.")
                return

    def _initialize_engines(self) -> Queue[Any]:
        # PaddleX caches an empty model host list after a failed connectivity
        # probe, so warmup retries would never reach the network again.
        os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
        from paddleocr import PaddleOCR

        class MobilePaddleOCR(PaddleOCR):
            # PaddleOCR 3.8 resolves `lang` to model names here; the version is pinned.
            def _get_ocr_model_names(self, lang, ocr_version):
                names = super()._get_ocr_model_names(lang, ocr_version)
                return tuple(MOBILE_MODELS.get(name, name) for name in names)

        # PaddleX logs model paths and raw download errors at INFO and WARNING.
        logging.getLogger("paddlex").setLevel(logging.ERROR)
        engines: Queue[Any] = Queue(self._concurrency)
        sample = np.zeros((32, 128, 3), dtype=np.uint8)
        for _ in range(self._concurrency):
            engine = MobilePaddleOCR(
                lang=self.language,
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=True,
            )
            engine.predict(sample)
            engines.put_nowait(engine)
        return engines

    def recognize(self, image: Image.Image) -> list[TextDetection]:
        with self._lock:
            engines = self._engines
        if engines is None:
            raise RuntimeError("OCR model is not ready.")
        engine = engines.get_nowait()
        try:
            # PaddleX reads arrays as BGR, like images loaded by OpenCV.
            bgr = np.ascontiguousarray(np.asarray(image.convert("RGB"))[:, :, ::-1])
            return decode_paddle_detections(engine.predict(bgr), *image.size)
        finally:
            engines.put_nowait(engine)


def decode_paddle_detections(results: Any, width: int, height: int) -> list[TextDetection]:
    """Decode PaddleOCR 3.x OCR results, one mapping per input image."""
    if not isinstance(results, (list, tuple)):
        return []
    detections = []
    for page in results:
        if not isinstance(page, Mapping):
            continue
        columns = [page.get(key) for key in ("rec_texts", "rec_scores", "rec_polys")]
        try:
            lengths = {len(column) for column in columns}
        except TypeError:
            continue
        if len(lengths) != 1:
            continue
        for text, score, polygon in zip(*columns):
            detection = _decode_detection(text, score, polygon, width, height)
            if detection is not None:
                detections.append(detection)
    return detections


def _decode_detection(text: Any, score: Any, polygon: Any, width: int, height: int) -> TextDetection | None:
    if not isinstance(text, str):
        return None
    text = " ".join(text.split())
    if hasattr(polygon, "tolist"):
        polygon = polygon.tolist()
    if not text or not isinstance(polygon, (list, tuple)):
        return None
    points = [point for point in polygon if isinstance(point, (list, tuple)) and len(point) >= 2]
    if not points:
        return None
    try:
        confidence = float(score)
        xs = [float(point[0]) for point in points]
        ys = [float(point[1]) for point in points]
    except (TypeError, ValueError, OverflowError):
        return None
    if not all(isfinite(value) for value in (confidence, *xs, *ys)):
        return None
    left, top = max(0.0, min(xs) / width), max(0.0, min(ys) / height)
    right, bottom = min(1.0, max(xs) / width), min(1.0, max(ys) / height)
    if right <= left or bottom <= top:
        return None
    return {
        "text": text,
        "confidence": max(0.0, min(1.0, confidence)),
        "bounds": {"left": left, "top": top, "width": right - left, "height": bottom - top},
    }

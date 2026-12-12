import asyncio
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from types import SimpleNamespace

import numpy as np
from PIL import Image
import pytest

from ocr_sidecar import runtime as runtime_module
from ocr_sidecar.runtime import OcrRuntime, decode_paddle_detections


def test_parallel_inference_uses_distinct_warmed_predictors(monkeypatch):
    predictions = Barrier(2)
    instances = []

    class Paddle:
        def __init__(self, **_options):
            self.warmed = False
            instances.append(self)

        def predict(self, _image):
            if not self.warmed:
                self.warmed = True
                return [page()]
            predictions.wait(timeout=2)
            return [page([str(instances.index(self))], [0.99], [np.array([[0, 0], [80, 0], [80, 20], [0, 20]])])]

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=Paddle))
    runtime = OcrRuntime("en", 2)
    asyncio.run(runtime.warmup())
    assert runtime.readiness.ready
    with ThreadPoolExecutor(2) as executor:
        image = Image.new("RGB", (100, 50))
        results = list(executor.map(runtime.recognize, (image, image)))
    assert {result[0]["text"] for result in results} == {"0", "1"}
    assert results[0][0]["bounds"] == {"left": 0, "top": 0, "width": 0.8, "height": 0.4}


class HTTPError(Exception):
    def __init__(self, status):
        super().__init__(f"{status} for url: https://model.invalid/private")
        self.response = SimpleNamespace(status_code=status)


def download_failure(cause):
    """Mirror how PaddleX wraps the model host's error after the last host fails."""
    try:
        raise cause
    except Exception as error:
        try:
            raise Exception("Encounter exception when download model from bos. No model source is available!") from error
        except Exception as wrapped:
            return wrapped


@pytest.mark.parametrize("recover", [True, False])
@pytest.mark.parametrize("cause, status", [
    (HTTPError(503), "503"),
    (ConnectionError("https://model.invalid/private unreachable"), "None"),
    (TimeoutError("https://model.invalid/private timed out"), "None"),
])
def test_transient_model_download_failure_retries_with_a_fixed_limit(monkeypatch, caplog, recover, cause, status):
    class Paddle:
        attempts = 0

        def __init__(self, **_options):
            Paddle.attempts += 1
            if not recover or Paddle.attempts == 1:
                raise download_failure(cause)

        def predict(self, _image):
            return [page()]

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=Paddle))
    monkeypatch.setattr(runtime_module, "_WARMUP_RETRY_DELAYS", (0, 0))
    runtime = OcrRuntime("en", 1)
    asyncio.run(runtime.warmup())
    assert Paddle.attempts == (2 if recover else 3)
    assert runtime.readiness.ready is recover
    assert runtime.readiness.state == ("ready" if recover else "failed")
    assert runtime.readiness.failure_code == (None if recover else "ocr_model_download_unavailable")
    assert "Exception" in caplog.text
    assert f"http_status={status}" in caplog.text
    assert "model.invalid" not in caplog.text


@pytest.mark.parametrize("error, code", [
    (PermissionError("sensitive cache path"), "ocr_model_cache_inaccessible"),
    (download_failure(PermissionError("sensitive cache path")), "ocr_model_cache_inaccessible"),
    (download_failure(HTTPError(404)), "ocr_model_download_failed"),
    (ValueError("No models are available for lang='xx' and ocr_version=None."), "ocr_model_initialization_failed"),
])
def test_permanent_initialization_failure_is_reported_without_retry(monkeypatch, error, code):
    class Paddle:
        attempts = 0

        def __init__(self, **_options):
            Paddle.attempts += 1
            raise error

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=Paddle))
    runtime = OcrRuntime("en", 1)
    asyncio.run(runtime.warmup())
    assert Paddle.attempts == 1
    assert runtime.readiness.state == "failed"
    assert runtime.readiness.failure_code == code
    assert str(error) not in runtime.readiness.message


def test_shutdown_cancels_retry_backoff(monkeypatch):
    class Paddle:
        attempts = 0

        def __init__(self, **_options):
            Paddle.attempts += 1
            raise TimeoutError("download timed out")

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=Paddle))
    runtime = OcrRuntime("en", 1)

    async def exercise():
        warmup = asyncio.create_task(runtime.warmup())
        async with asyncio.timeout(2):
            while runtime.readiness.state == "initializing":
                await asyncio.sleep(0)
        assert runtime.readiness.state == "retrying"
        warmup.cancel()
        with pytest.raises(asyncio.CancelledError):
            await warmup

    asyncio.run(exercise())
    assert Paddle.attempts == 1


def page(texts=(), scores=(), polys=()):
    """A PaddleOCR 3.x OCRResult is a dict with parallel recognition columns."""
    return {"rec_texts": list(texts), "rec_scores": list(scores), "rec_polys": list(polys), "rec_boxes": np.array([])}


def test_decodes_polygons_into_normalized_bounds():
    polygon = np.array([[10, 5], [40, 5], [40, 15], [10, 15]], dtype=np.int16)
    assert decode_paddle_detections([page(["  Total  "], [np.float32(0.95)], [polygon])], 100, 50) == [{
        "text": "Total", "confidence": pytest.approx(0.95),
        "bounds": {"left": 0.1, "top": 0.1, "width": pytest.approx(0.3), "height": pytest.approx(0.2)},
    }]


def test_skips_invalid_predictor_rows_without_losing_valid_text():
    box = [[0, 0], [80, 20]]
    rows = [
        ("incomplete", None, box),
        ("missing box", 0.9, None),
        ("invalid point", 0.7, [["unknown", 0], [20, 10]]),
        (None, 0.8, box),
        ("   ", 0.8, box),
        ("valid", 0.99, np.array(box)),
    ]
    texts, scores, polys = zip(*rows)
    assert [row["text"] for row in decode_paddle_detections([page(texts, scores, polys)], 100, 50)] == ["valid"]


@pytest.mark.parametrize("results", [
    None,
    [None],
    [{"rec_texts": ["text"], "rec_scores": [0.9]}],
    [page(["text", "other"], [0.9], [[[0, 0], [80, 20]]])],
])
def test_ignores_malformed_pages(results):
    assert decode_paddle_detections(results, 100, 50) == []


def test_passes_bgr_pixels_to_paddle(monkeypatch):
    seen = []

    class Paddle:
        def __init__(self, **options):
            assert options["use_doc_orientation_classify"] is False
            assert options["use_doc_unwarping"] is False
            assert options["use_textline_orientation"] is True
            assert options["lang"] == "en"

        def predict(self, image):
            seen.append(image)
            return [page()]

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=Paddle))
    runtime = OcrRuntime("en", 1)
    asyncio.run(runtime.warmup())
    runtime.recognize(Image.new("RGB", (4, 2), (255, 0, 0)))
    assert seen[-1].shape == (2, 4, 3)
    assert seen[-1][0, 0].tolist() == [0, 0, 255]


@pytest.mark.parametrize("language, upstream, expected", [
    ("en", ("PP-OCRv6_medium_det", "PP-OCRv6_medium_rec"), ("PP-OCRv6_small_det", "PP-OCRv6_small_rec")),
    ("korean", ("PP-OCRv5_server_det", "korean_PP-OCRv5_mobile_rec"), ("PP-OCRv5_mobile_det", "korean_PP-OCRv5_mobile_rec")),
    ("ka", ("PP-OCRv3_mobile_det", "ka_PP-OCRv3_mobile_rec"), ("PP-OCRv3_mobile_det", "ka_PP-OCRv3_mobile_rec")),
    ("xx", (None, None), (None, None)),
])
def test_uses_the_mobile_tier_of_the_language_models(monkeypatch, language, upstream, expected):
    selected = []

    class Paddle:
        def __init__(self, *, lang, **_options):
            selected.append(self._get_ocr_model_names(lang, None))

        def _get_ocr_model_names(self, lang, _ocr_version):
            assert lang == language
            return upstream

        def predict(self, _image):
            return [page()]

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=Paddle))
    asyncio.run(OcrRuntime(language, 1).warmup())
    assert selected == [expected]

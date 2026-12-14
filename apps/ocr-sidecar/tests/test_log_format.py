import json
import logging
import logging.config

from ocr_sidecar.log_format import PinoFormatter, log_config


def _record(name: str, level: int, msg: str, args: object = None, exc_info: object = None) -> logging.LogRecord:
    return logging.LogRecord(name, level, __file__, 1, msg, args, exc_info)


def test_writes_a_pino_shaped_line():
    entry = json.loads(PinoFormatter().format(_record("ocr_sidecar.runtime", logging.WARNING, "warmup %s", ("slow",))))
    assert entry["level"] == 40
    assert entry["service"] == "ocr-sidecar"
    assert entry["msg"] == "warmup slow"
    assert entry["logger"] == "ocr_sidecar.runtime"
    assert isinstance(entry["time"], int)


def test_writes_a_request_like_the_other_services_without_its_query():
    record = _record("uvicorn.access", logging.INFO, '%s - "%s %s HTTP/%s" %d', ("172.30.0.2:5000", "POST", "/ocr?token=x", "1.1", 200))
    entry = json.loads(PinoFormatter().format(record))
    assert entry["level"] == 20
    assert entry["msg"] == "request completed"
    assert entry["req"] == {"method": "POST", "url": "/ocr", "protocol": "HTTP/1.1"}
    assert entry["res"] == {"statusCode": 200}


def test_keeps_an_exception_on_the_line():
    try:
        raise ValueError("bad image")
    except ValueError:
        import sys

        record = _record("uvicorn.error", logging.ERROR, "failed", exc_info=sys.exc_info())
    line = PinoFormatter().format(record)
    assert "\n" not in line
    entry = json.loads(line)
    assert entry["level"] == 50
    assert entry["err"]["type"] == "ValueError"
    assert entry["err"]["message"] == "bad image"
    assert "Traceback" in entry["err"]["stack"]


def test_log_config_is_accepted_by_logging():
    logging.config.dictConfig(log_config("warning"))
    assert logging.getLogger().level == logging.WARNING

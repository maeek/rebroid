from ocr_sidecar.serve import uvicorn_log_options


def test_requests_are_logged_only_at_debug():
    assert uvicorn_log_options("debug") == {"log_level": "debug", "access_log": True}
    assert uvicorn_log_options(" INFO ") == {"log_level": "info", "access_log": False}
    assert uvicorn_log_options("warn") == {"log_level": "warning", "access_log": False}


def test_unknown_or_missing_levels_use_info():
    assert uvicorn_log_options(None) == {"log_level": "info", "access_log": False}
    assert uvicorn_log_options("trace") == {"log_level": "info", "access_log": False}

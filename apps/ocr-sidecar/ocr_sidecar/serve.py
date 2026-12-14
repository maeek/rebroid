"""Starts the OCR sidecar with the log level every Rebroid service follows."""

import os

import uvicorn

from ocr_sidecar.log_format import log_config

_UVICORN_LEVELS = {"error": "error", "warn": "warning", "info": "info", "debug": "debug"}


def uvicorn_log_options(value: str | None) -> dict[str, object]:
    """Maps REBROID_LOG_LEVEL to uvicorn: a line per request only at debug, like the other services."""
    level = (value or "").strip().lower()
    if level not in _UVICORN_LEVELS:
        level = "info"
    return {"log_level": _UVICORN_LEVELS[level], "access_log": level == "debug"}


def main() -> None:
    options = uvicorn_log_options(os.environ.get("REBROID_LOG_LEVEL"))
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.environ["PORT"]),
        # Every logger, uvicorn's and the OCR runtime's, writes the JSON lines the other services do.
        log_config=log_config(str(options["log_level"])),
        **options,
    )


if __name__ == "__main__":
    main()

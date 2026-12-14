"""Starts the OCR sidecar with the log level every Rebroid service follows."""

import os

import uvicorn

_UVICORN_LEVELS = {"error": "error", "warn": "warning", "info": "info", "debug": "debug"}


def uvicorn_log_options(value: str | None) -> dict[str, object]:
    """Maps REBROID_LOG_LEVEL to uvicorn: a line per request only at debug, like the other services."""
    level = (value or "").strip().lower()
    if level not in _UVICORN_LEVELS:
        level = "info"
    return {"log_level": _UVICORN_LEVELS[level], "access_log": level == "debug"}


def main() -> None:
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=int(os.environ["PORT"]),
        **uvicorn_log_options(os.environ.get("REBROID_LOG_LEVEL")),
    )


if __name__ == "__main__":
    main()

"""Log lines in the format every Rebroid process writes: one Pino-shaped JSON object per line."""

import json
import logging

SERVICE = "ocr-sidecar"

# Python's levels as Pino's numbers.
_PINO_LEVELS = (
    (logging.CRITICAL, 60),
    (logging.ERROR, 50),
    (logging.WARNING, 40),
    (logging.INFO, 30),
)


def pino_level(levelno: int) -> int:
    for threshold, value in _PINO_LEVELS:
        if levelno >= threshold:
            return value
    return 20


class PinoFormatter(logging.Formatter):
    """Formats a record as `level`, `time` in milliseconds, `service` and `msg`, plus its fields."""

    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, object] = {
            "level": pino_level(record.levelno),
            "time": int(record.created * 1000),
            "service": SERVICE,
            "logger": record.name,
        }
        args = record.args
        if record.name == "uvicorn.access" and isinstance(args, tuple) and len(args) == 5:
            # One line per request, at debug like the other services' request lines, without the
            # query string.
            client, method, path, http_version, status = args
            entry.update(
                level=20,
                msg="request completed",
                remoteAddress=client,
                req={"method": method, "url": str(path).split("?", 1)[0], "protocol": f"HTTP/{http_version}"},
                res={"statusCode": status},
            )
        else:
            entry["msg"] = record.getMessage()
        if record.exc_info and record.exc_info[0] is not None:
            entry["err"] = {
                "type": record.exc_info[0].__name__,
                "message": str(record.exc_info[1]),
                "stack": self.formatException(record.exc_info),
            }
        return json.dumps(entry, ensure_ascii=False, default=str, separators=(",", ":"))


def log_config(level: str) -> dict[str, object]:
    """A `logging.config.dictConfig` for uvicorn that sends every logger through `PinoFormatter`."""
    handler = {"handlers": ["default"], "propagate": False}
    return {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {"pino": {"()": PinoFormatter}},
        "handlers": {
            "default": {"class": "logging.StreamHandler", "formatter": "pino", "stream": "ext://sys.stdout"},
        },
        "loggers": {"uvicorn": handler, "uvicorn.error": {"propagate": True}, "uvicorn.access": handler},
        "root": {"handlers": ["default"], "level": level.upper()},
    }

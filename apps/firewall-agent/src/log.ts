import {
  formatLogLine,
  type LogLineLevel,
} from "@rebroid/core/logging/log-line";

type LogFields = Record<string, unknown>;

const write = (level: LogLineLevel, msg: string, fields?: LogFields) =>
  (level === "info" ? process.stdout : process.stderr).write(
    `${formatLogLine(level, "firewall-agent", msg, fields)}\n`,
  );

/** The agent's log lines, in the format every Rebroid process writes. */
export const log = {
  info: (msg: string, fields?: LogFields) => write("info", msg, fields),
  warn: (msg: string, fields?: LogFields) => write("warn", msg, fields),
  error: (msg: string, fields?: LogFields) => write("error", msg, fields),
};

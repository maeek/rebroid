import {
  type LogLevel,
  logLevelIncludes,
} from "@rebroid/core/logging/log-level";
import { formatLogLine } from "@rebroid/core/logging/log-line";

/** The relay's log lines from `activeLevel` up, in the format every Rebroid process writes. */
export const createLog = (activeLevel: LogLevel) => {
  const write =
    (level: LogLevel) => (msg: string, fields?: Record<string, unknown>) => {
      if (!logLevelIncludes(activeLevel, level)) return;
      const stream =
        level === "warn" || level === "error" ? process.stderr : process.stdout;
      stream.write(`${formatLogLine(level, "stream-relay", msg, fields)}\n`);
    };
  return { debug: write("debug"), info: write("info"), error: write("error") };
};

export type RelayLog = ReturnType<typeof createLog>;

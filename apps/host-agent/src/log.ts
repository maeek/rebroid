import type { AgentLog } from "@rebroid/agent-protocol";
import {
  type LogLevel,
  logLevelIncludes,
} from "@rebroid/core/logging/log-level";
import { formatLogLine } from "@rebroid/core/logging/log-line";

/** The agent's log lines from `activeLevel` up, in the format every Rebroid process writes. */
export const createLog = (activeLevel: LogLevel): AgentLog => {
  const write =
    (level: LogLevel) =>
    (message: string, fields?: Record<string, unknown>) => {
      if (!logLevelIncludes(activeLevel, level)) return;
      process.stdout.write(
        `${formatLogLine(level, "host-agent", message, fields)}\n`,
      );
    };
  return {
    debug: write("debug"),
    info: write("info"),
    warn: write("warn"),
    error: write("error"),
  };
};

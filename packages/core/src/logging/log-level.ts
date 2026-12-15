/**
 * The one log verbosity every Rebroid service follows. `info` records lifecycle events, such as a
 * device starting or a backup finishing; `debug` adds a line per HTTP request, polling and stream
 * detail. Each level includes the ones before it.
 */
export const logLevels = ["error", "warn", "info", "debug"] as const;

export type LogLevel = (typeof logLevels)[number];

export const defaultLogLevel: LogLevel = "info";

export const isLogLevel = (value: unknown): value is LogLevel =>
  typeof value === "string" && (logLevels as readonly string[]).includes(value);

/** Reads a level such as `REBROID_LOG_LEVEL`, ignoring case and surrounding space; anything else is the default. */
export const parseLogLevel = (
  value: string | undefined,
  fallback: LogLevel = defaultLogLevel,
): LogLevel => {
  const normalized = value?.trim().toLowerCase();
  return isLogLevel(normalized) ? normalized : fallback;
};

/** Whether a message at `messageLevel` is written while the service runs at `activeLevel`. */
export const logLevelIncludes = (
  activeLevel: LogLevel,
  messageLevel: LogLevel,
) => logLevels.indexOf(messageLevel) <= logLevels.indexOf(activeLevel);

const nestLogLevels = {
  error: ["fatal", "error"],
  warn: ["fatal", "error", "warn"],
  info: ["fatal", "error", "warn", "log"],
  debug: ["fatal", "error", "warn", "log", "debug", "verbose"],
} as const satisfies Record<LogLevel, readonly string[]>;

/** The NestJS logger levels for a Rebroid level. */
export const nestLogLevelsFor = (level: LogLevel) => [...nestLogLevels[level]];

/**
 * The services whose level an administrator can change while they run. The orchestrator applies its
 * own, the web console follows it, and the orchestrator sends the display services theirs.
 */
export const adjustableLogServices = [
  "orchestrator",
  "web",
  "display-sidecar",
  "external-adb",
] as const;

export type AdjustableLogService = (typeof adjustableLogServices)[number];

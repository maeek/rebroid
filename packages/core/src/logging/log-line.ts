/**
 * The one log line format every Rebroid process writes: a Pino-shaped JSON object per line, with
 * Pino's numeric `level`, `time` in epoch milliseconds, the `service` that wrote it and `msg`.
 * The orchestrator and the sidecars get it from Pino itself; the others write it with this.
 */
export const pinoLevels = {
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
} as const;

export type LogLineLevel = keyof typeof pinoLevels;

type LogFields = Record<string, unknown>;

/** Errors stringify as `{}`; keep what Pino's error serializer keeps. */
const serializeField = (value: unknown) =>
  value instanceof Error
    ? { type: value.name, message: value.message, stack: value.stack }
    : value;

/** One line without its newline. The record's own keys win over fields with the same names. */
export const formatLogLine = (
  level: LogLineLevel,
  service: string,
  msg: string,
  fields: LogFields = {},
  time = Date.now(),
) =>
  JSON.stringify({
    ...Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        serializeField(value),
      ]),
    ),
    level: pinoLevels[level],
    time,
    service,
    msg,
  });

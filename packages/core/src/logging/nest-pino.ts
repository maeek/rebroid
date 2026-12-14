/**
 * Turns a NestJS log call into Pino arguments, so a Nest app's own messages share its Pino
 * logger's lines, levels and fields. Framework-free: each app's `ConsoleLogger` subclass calls it.
 */
export const pinoMethodForNestLevel = {
  verbose: "trace",
  debug: "debug",
  log: "info",
  warn: "warn",
  error: "error",
  fatal: "fatal",
} as const;

export type NestLogLevel = keyof typeof pinoMethodForNestLevel;

export type NestLogDetails = {
  context?: string;
  errorStack?: unknown;
  /** Nest 12 passes plain objects after the message as structured params. */
  params?: Record<string, unknown>;
};

/** The fields object and the message Pino takes, as `logger[method](fields, msg)`. */
export const nestToPinoArguments = (
  message: unknown,
  { context, errorStack, params }: NestLogDetails,
): [Record<string, unknown>, string?] => {
  // The logger's context wins over a param with the same name.
  const metadata = {
    ...params,
    context: context || undefined,
    stack: errorStack,
  };
  if (typeof message === "string") return [metadata, message];
  if (message instanceof Error)
    return [{ ...metadata, err: message }, message.message];
  if (message && typeof message === "object" && !Array.isArray(message))
    return [{ ...message, ...metadata }];
  return [{ ...metadata, message }];
};

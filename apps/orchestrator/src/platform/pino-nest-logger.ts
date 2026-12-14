import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import type { FastifyBaseLogger } from 'fastify';

const pinoLevels = {
  verbose: 'trace',
  debug: 'debug',
  log: 'info',
  warn: 'warn',
  error: 'error',
  fatal: 'fatal',
} as const satisfies Record<LogLevel, keyof FastifyBaseLogger>;

export class PinoNestLogger extends ConsoleLogger {
  private readonly logger: FastifyBaseLogger;

  constructor(logger: FastifyBaseLogger) {
    // Nest's own levels stay open; the Fastify logger's level filters every entry, so a level
    // change in the server settings applies to Nest logs too.
    super({ json: true });
    this.logger = logger;
  }

  protected override printAsJson(
    message: unknown,
    {
      context,
      logLevel,
      errorStack,
      params,
    }: {
      context: string;
      logLevel: LogLevel;
      errorStack?: unknown;
      params?: Record<string, unknown>;
    },
  ) {
    const write = this.logger[pinoLevels[logLevel]].bind(this.logger);
    // Nest 12 passes plain objects after the message as structured params.
    const metadata = {
      ...params,
      context: context || undefined,
      stack: errorStack,
    };
    if (typeof message === 'string') {
      write(metadata, message);
    } else if (message instanceof Error) {
      write({ ...metadata, err: message }, message.message);
    } else if (
      message &&
      typeof message === 'object' &&
      !Array.isArray(message)
    ) {
      write({ ...message, ...metadata });
    } else {
      write({ ...metadata, message });
    }
  }
}

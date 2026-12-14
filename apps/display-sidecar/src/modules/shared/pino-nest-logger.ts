import { ConsoleLogger, type LogLevel } from "@nestjs/common";
import type { FastifyBaseLogger } from "fastify";
import {
  nestToPinoArguments,
  pinoMethodForNestLevel,
  type NestLogDetails,
} from "@rebroid/core/logging/nest-pino";

/** Writes Nest's own messages through the sidecar's Pino logger, as the orchestrator does. */
export class PinoNestLogger extends ConsoleLogger {
  private readonly logger: FastifyBaseLogger;

  constructor(logger: FastifyBaseLogger) {
    // Nest"s own levels stay open; the Fastify logger"s level filters every entry, so a level
    // change in the server settings applies to Nest logs too.
    super({ json: true });
    this.logger = logger;
  }

  protected override printAsJson(
    message: unknown,
    details: NestLogDetails & { logLevel: LogLevel },
  ) {
    const method = pinoMethodForNestLevel[details.logLevel];
    const [fields, msg] = nestToPinoArguments(message, details);
    if (msg === undefined) this.logger[method](fields);
    else this.logger[method](fields, msg);
  }
}

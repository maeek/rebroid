import { Injectable, Logger, Optional } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import {
  nestLogLevelsFor,
  parseLogLevel,
  type LogLevel,
} from "@rebroid/core/logging/log-level";

/** The level the sidecar starts at, from REBROID_LOG_LEVEL. */
export const startupLogLevel = () =>
  parseLogLevel(process.env.REBROID_LOG_LEVEL);

/** Applies the log level the orchestrator sends with each feature snapshot. */
@Injectable()
export class SidecarLogLevelService {
  private level = startupLogLevel();

  constructor(@Optional() private readonly adapterHost?: HttpAdapterHost) {}

  current() {
    return this.level;
  }

  apply(level: LogLevel) {
    if (level === this.level) return;
    this.level = level;
    const fastify = this.adapterHost?.httpAdapter?.getInstance() as
      { log?: { level: string } } | undefined;
    if (fastify?.log) fastify.log.level = level;
    Logger.overrideLogger(nestLogLevelsFor(level));
    Logger.log(`Log level is now ${level}.`, SidecarLogLevelService.name);
  }
}

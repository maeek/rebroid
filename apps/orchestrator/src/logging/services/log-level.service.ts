import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { parseLogLevel, type LogLevel } from '@rebroid/core/logging/log-level';
import {
  LOG_LEVEL_SETTINGS,
  type LogLevelSettings,
} from '../../settings/contracts/settings-ports';
import type { RuntimeLogLevelPort } from '../contracts/runtime-log-level.port';

/**
 * Applies the saved log level to the orchestrator's logger and tells the modules that pass it on
 * to the sidecars. Without a saved level, the level from REBROID_LOG_LEVEL applies.
 */
@Injectable()
export class LogLevelService
  implements RuntimeLogLevelPort, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(LogLevelService.name);
  private readonly listeners = new Set<(level: LogLevel) => void>();
  private readonly startup = parseLogLevel(process.env.REBROID_LOG_LEVEL);
  private level = this.startup;
  private unsubscribe?: () => void;

  constructor(
    @Inject(LOG_LEVEL_SETTINGS) private readonly settings: LogLevelSettings,
    @Optional() private readonly adapterHost?: HttpAdapterHost,
  ) {}

  async onModuleInit() {
    this.unsubscribe = await this.settings.subscribeLogLevel((saved) =>
      this.apply(saved ?? this.startup),
    );
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.listeners.clear();
  }

  current() {
    return this.level;
  }

  startupLevel() {
    return this.startup;
  }

  subscribe(listener: (level: LogLevel) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async update(level: LogLevel) {
    await this.settings.updateLogLevel(level);
    return { level: this.level, startupLevel: this.startup };
  }

  private apply(level: LogLevel) {
    const changed = level !== this.level;
    this.level = level;
    const fastify = this.adapterHost?.httpAdapter?.getInstance() as
      { log?: { level: string } } | undefined;
    if (fastify?.log) fastify.log.level = level;
    if (!changed) return;
    this.logger.log(`Log level is now ${level}.`);
    for (const listener of this.listeners) {
      try {
        listener(level);
      } catch {
        this.logger.warn('A log level subscriber failed.');
      }
    }
  }
}

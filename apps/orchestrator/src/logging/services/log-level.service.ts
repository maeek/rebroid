import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  adjustableLogServices,
  parseLogLevel,
  type AdjustableLogService,
  type LogLevel,
} from '@rebroid/core/logging/log-level';
import {
  LOG_LEVEL_SETTINGS,
  type LogLevelSettings,
  type SavedLogLevels,
} from '../../settings/contracts/settings-ports';
import type { RuntimeLogLevelPort } from '../contracts/runtime-log-level.port';

type LevelListener = (level: LogLevel) => void;

/**
 * Applies the orchestrator's saved level to its own logger and tells the modules that pass the
 * other services' levels on. A service without a saved level runs at REBROID_LOG_LEVEL.
 */
@Injectable()
export class LogLevelService
  implements RuntimeLogLevelPort, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(LogLevelService.name);
  private readonly listeners = new Map<
    AdjustableLogService,
    Set<LevelListener>
  >();
  private readonly startup = parseLogLevel(process.env.REBROID_LOG_LEVEL);
  private readonly levels = new Map<AdjustableLogService, LogLevel>(
    adjustableLogServices.map((service) => [service, this.startup]),
  );
  private unsubscribe?: () => void;

  constructor(
    @Inject(LOG_LEVEL_SETTINGS) private readonly settings: LogLevelSettings,
    @Optional() private readonly adapterHost?: HttpAdapterHost,
  ) {}

  async onModuleInit() {
    this.unsubscribe = await this.settings.subscribeLogLevels((saved) =>
      this.apply(saved),
    );
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.listeners.clear();
  }

  current(service: AdjustableLogService) {
    return this.levels.get(service) ?? this.startup;
  }

  startupLevel() {
    return this.startup;
  }

  /** Every adjustable service with the level it runs at now, in a stable order. */
  snapshot() {
    return {
      startupLevel: this.startup,
      services: adjustableLogServices.map((service) => ({
        service,
        level: this.current(service),
      })),
    };
  }

  subscribe(service: AdjustableLogService, listener: LevelListener) {
    const listeners = this.listeners.get(service) ?? new Set<LevelListener>();
    listeners.add(listener);
    this.listeners.set(service, listeners);
    return () => {
      listeners.delete(listener);
    };
  }

  async update(changes: { service: AdjustableLogService; level: LogLevel }[]) {
    const levels: SavedLogLevels = {};
    for (const { service, level } of changes) {
      if (levels[service] !== undefined) {
        throw new BadRequestException(
          `The level for ${service} is given more than once.`,
        );
      }
      levels[service] = level;
    }
    await this.settings.updateLogLevels(levels);
    return this.snapshot();
  }

  private apply(saved: SavedLogLevels) {
    for (const service of adjustableLogServices) {
      const level = saved[service] ?? this.startup;
      if (level === this.levels.get(service)) continue;
      this.levels.set(service, level);
      if (service === 'orchestrator') this.applyOwnLevel(level);
      for (const listener of this.listeners.get(service) ?? []) {
        try {
          listener(level);
        } catch {
          this.logger.warn(`A ${service} log level subscriber failed.`);
        }
      }
    }
  }

  private applyOwnLevel(level: LogLevel) {
    const fastify = this.adapterHost?.httpAdapter?.getInstance() as
      { log?: { level: string } } | undefined;
    if (fastify?.log) fastify.log.level = level;
    this.logger.log(`Log level is now ${level}.`);
  }
}

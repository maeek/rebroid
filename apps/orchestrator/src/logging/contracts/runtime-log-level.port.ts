import type {
  AdjustableLogService,
  LogLevel,
} from '@rebroid/core/logging/log-level';

/** Each service's log level now, for modules that pass it to the services they manage. */
export interface RuntimeLogLevelPort {
  current(service: AdjustableLogService): LogLevel;
  /** Calls the listener after the service's level changes; returns the unsubscribe function. */
  subscribe(
    service: AdjustableLogService,
    listener: (level: LogLevel) => void,
  ): () => void;
}

export const RUNTIME_LOG_LEVEL = Symbol('RUNTIME_LOG_LEVEL');

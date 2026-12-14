import type { LogLevel } from '@rebroid/core/logging/log-level';

/** The log level the orchestrator runs at now, for modules that pass it to other services. */
export interface RuntimeLogLevelPort {
  current(): LogLevel;
  /** Calls the listener after each change; returns the unsubscribe function. */
  subscribe(listener: (level: LogLevel) => void): () => void;
}

export const RUNTIME_LOG_LEVEL = Symbol('RUNTIME_LOG_LEVEL');

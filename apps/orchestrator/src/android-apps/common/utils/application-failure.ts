import { HttpException } from '@nestjs/common';
import { getErrorMessage } from '../../../common/error-message';
import { OperationDeadlineExceededError } from '../../../common/operation-deadline';
import { GuestCommandFailedException } from '../../../device-runtime/contracts/device-guest-shell.port';
import type { DeviceRuntimeState } from '../../../device-runtime/contracts/device-runtime-observation.port';
import type { AndroidApplicationFailure } from '../../android-application.entity';
import type {
  ApplicationFailureCode,
  ApplicationFailureOperation,
} from '../../contracts/application-failure';

/** A failure whose code is known where it is thrown. */
export class ApplicationFailureError extends Error {
  constructor(
    readonly code: ApplicationFailureCode,
    message: string,
    readonly exitCode: number | null = null,
  ) {
    super(message);
    this.name = 'ApplicationFailureError';
  }
}

const notRetryable = new Set<ApplicationFailureCode>([
  'container_command_failed',
  'startup_command_finished',
]);

export const applicationFailure = (
  code: ApplicationFailureCode,
  operation: ApplicationFailureOperation,
  technical: string | null,
  exitCode: number | null = null,
): AndroidApplicationFailure => ({
  code,
  operation,
  stage: null,
  retryable: !notRetryable.has(code),
  technical,
  exitCode,
  occurredAt: new Date().toISOString(),
  cause: null,
});

const httpErrorCode = (error: HttpException) => {
  const response = error.getResponse();
  return typeof response === 'object' && response !== null
    ? (response as { code?: unknown }).code
    : undefined;
};

/** Classifies a caught error by its type, never by its message. */
export const failureFromError = (
  error: unknown,
  operation: ApplicationFailureOperation,
): AndroidApplicationFailure => {
  const technical = getErrorMessage(error);
  if (error instanceof ApplicationFailureError) {
    return applicationFailure(error.code, operation, technical, error.exitCode);
  }
  if (error instanceof GuestCommandFailedException) {
    return applicationFailure(
      'container_command_failed',
      operation,
      technical,
      error.details.exitCode,
    );
  }
  if (error instanceof OperationDeadlineExceededError) {
    return applicationFailure('operation_timed_out', operation, technical);
  }
  if (
    error instanceof HttpException &&
    httpErrorCode(error) === 'container_engine_unavailable'
  ) {
    return applicationFailure(
      'container_engine_unavailable',
      operation,
      technical,
    );
  }
  return applicationFailure('unknown', operation, technical);
};

/** Classifies a container that stopped running on its own. */
export const runtimeExitFailureCode = (
  runtimeState: Pick<DeviceRuntimeState, 'exists' | 'oomKilled' | 'exitCode'>,
  beforeReady: boolean,
): ApplicationFailureCode => {
  if (!runtimeState.exists) return 'container_missing';
  if (runtimeState.oomKilled) return 'container_oom_killed';
  if (beforeReady && runtimeState.exitCode === 0) {
    return 'startup_command_finished';
  }
  return 'container_exited';
};

const operationSummaries: Record<ApplicationFailureOperation, string> = {
  provision: 'Setup failed.',
  start: 'Start failed.',
  install_apk: 'APK install failed.',
  stop: 'Stop did not finish cleanly.',
  remove: 'Removal paused after repeated cleanup failures.',
  recreate: 'Runtime recreation failed.',
  runtime: 'The app stopped unexpectedly.',
};

/** A short status line that never carries raw engine text. */
export const failureStatusMessage = (operation: ApplicationFailureOperation) =>
  operationSummaries[operation];

/**
 * Completes a new failure from the state it interrupts: the stage the app had
 * reached, and any unresolved earlier failure as its cause.
 */
export const settleFailure = (
  failure: AndroidApplicationFailure,
  current: {
    lifecycleStage: AndroidApplicationFailure['stage'];
    failure: AndroidApplicationFailure | null;
  },
): AndroidApplicationFailure => {
  const previous = current.failure;
  return {
    ...failure,
    stage: failure.stage ?? current.lifecycleStage,
    cause:
      failure.cause ??
      (previous && previous.occurredAt !== failure.occurredAt
        ? {
            code: previous.code,
            operation: previous.operation,
            technical: previous.technical,
            occurredAt: previous.occurredAt,
          }
        : null),
  };
};

const startFailureOperations = new Set<ApplicationFailureOperation>([
  'provision',
  'start',
  'recreate',
]);

/**
 * A container left running by a failed provision, start or recreate never passed readiness or
 * the in-device ADB guard, so it must not be treated as a running app. The next Start replaces it.
 */
export const isFailedStart = (
  failure: AndroidApplicationFailure | null | undefined,
) => Boolean(failure && startFailureOperations.has(failure.operation));

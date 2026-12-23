import {
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import {
  containerChangeUncertain,
  containerFailures,
} from '@rebroid/core/automation/container-failures';
import {
  WorkloadContainerError,
  type WorkloadContainerFailure,
} from '../../docker/contracts/docker-workload-containers.port';
import {
  TargetOperationError,
  type TargetFailureOutcome,
} from '../../workflow-targets/contracts/machine-ports';

/** Failures that say the same whatever was asked of the container. */
const fixed: Partial<
  Record<
    WorkloadContainerFailure,
    { text: string; outcome: TargetFailureOutcome }
  >
> = {
  'not-found': { text: containerFailures.lost, outcome: 'not_found' },
  replaced: { text: containerFailures.replaced, outcome: 'not_found' },
  renamed: { text: containerFailures.replaced, outcome: 'not_found' },
  protected: {
    text: containerFailures.protected,
    outcome: 'unsupported',
  },
  unidentified: {
    text: containerFailures.unidentified,
    outcome: 'failed',
  },
  'host-access': {
    text: containerFailures.hostAccess,
    outcome: 'unsupported',
  },
  paused: { text: containerFailures.paused, outcome: 'failed' },
  'not-running': { text: containerFailures.notRunning, outcome: 'failed' },
  'too-many': {
    text: containerFailures.tooMany,
    outcome: 'failed',
  },
  'engine-away': {
    text: containerFailures.engineAway,
    outcome: 'failed',
  },
};

/** The engine's own words can name paths and secrets, so only its status counts. */
const refusalOf = (status: number | undefined) => {
  if (status === 403) return 'the container engine does not allow it.';
  if (status === 409) return 'the container is not in a state that allows it.';
  if (status !== undefined && status >= 500)
    return 'the container engine reported an error.';
  return 'the container engine refused it.';
};

/** What a request about a container is answered before anything runs on it. */
export const containerRefusal = (error: unknown): unknown => {
  if (!(error instanceof WorkloadContainerError)) return error;
  const text =
    fixed[error.reason]?.text ??
    `Reading the container failed: ${refusalOf(error.status)}`;
  return error.reason === 'not-found'
    ? new NotFoundException(text, { cause: error })
    : new ConflictException(text, { cause: error });
};

/** What a workflow step says about a container that did not do what was asked. */
export const containerOperationFailure = (
  subject: string,
  error: unknown,
): unknown => {
  if (error instanceof HttpException || error instanceof TargetOperationError)
    return error;
  if (!(error instanceof WorkloadContainerError)) return error;
  if (error.reason === 'uncertain')
    return new TargetOperationError(
      containerChangeUncertain(subject),
      'uncertain',
      { cause: error },
    );
  const known = fixed[error.reason];
  return new TargetOperationError(
    known?.text ?? `${subject} failed: ${refusalOf(error.status)}`,
    known?.outcome ?? 'failed',
    { cause: error },
  );
};

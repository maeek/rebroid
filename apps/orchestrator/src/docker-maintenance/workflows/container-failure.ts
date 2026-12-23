import {
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { machineUnavailable } from '@rebroid/core/automation/schedule-skips';
import {
  WorkloadContainerError,
  type WorkloadContainerFailure,
} from '../../docker/contracts/docker-workload-containers.port';
import {
  TargetOperationError,
  type TargetFailureOutcome,
} from '../../workflow-targets/contracts/machine-ports';

export const containerReplaced =
  'The container was recreated or renamed after it was chosen.';

/** Failures that say the same whatever was asked of the container. */
const fixed: Partial<
  Record<
    WorkloadContainerFailure,
    { text: string; outcome: TargetFailureOutcome }
  >
> = {
  'not-found': { text: machineUnavailable.containerLost, outcome: 'not_found' },
  replaced: { text: containerReplaced, outcome: 'not_found' },
  protected: {
    text: machineUnavailable.containerProtected,
    outcome: 'unsupported',
  },
  unidentified: {
    text: machineUnavailable.containersUnidentified,
    outcome: 'failed',
  },
  'host-access': {
    text: "Commands cannot run in this container because it has access to the host or to Rebroid's data.",
    outcome: 'unsupported',
  },
  paused: { text: 'The container is paused.', outcome: 'failed' },
  'not-running': { text: 'The container is not running.', outcome: 'failed' },
  'too-many': {
    text: 'Too many container commands are running.',
    outcome: 'failed',
  },
  'engine-away': {
    text: machineUnavailable.containerEngineAway,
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
      `${subject} may have run: the answer of the container engine was lost. Rebroid does not repeat it.`,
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

import { describe, it, expect } from 'vitest';
import { ConflictException } from '@nestjs/common';
import { publicFailureMessage } from '../../common/errors/public-failure-message';
import {
  WorkloadContainerError,
  type WorkloadContainerFailure,
} from '../../docker/contracts/docker-workload-containers.port';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import {
  containerOperationFailure,
  containerRefusal,
} from './container-failure';

const raw = new Error('open /var/lib/secret: denied');
const failure = (reason: WorkloadContainerFailure, status?: number) =>
  new WorkloadContainerError(reason, { cause: raw }, status);

describe('failures of containers', () => {
  it.each<[WorkloadContainerFailure, number | undefined, string, string]>([
    [
      'uncertain',
      undefined,
      'The restart may have run: the answer of the container engine was lost. Rebroid does not repeat it.',
      'uncertain',
    ],
    [
      'engine-away',
      undefined,
      'The container engine does not answer.',
      'failed',
    ],
    ['paused', undefined, 'The container is paused.', 'failed'],
    ['not-running', 409, 'The container is not running.', 'failed'],
    [
      'host-access',
      undefined,
      "Commands cannot run in this container because it has access to the host or to Rebroid's data.",
      'unsupported',
    ],
    [
      'too-many',
      undefined,
      'Too many container commands are running.',
      'failed',
    ],
    [
      'refused',
      403,
      'The restart failed: the container engine does not allow it.',
      'failed',
    ],
    [
      'refused',
      409,
      'The restart failed: the container is not in a state that allows it.',
      'failed',
    ],
    [
      'refused',
      500,
      'The restart failed: the container engine reported an error.',
      'failed',
    ],
    [
      'refused',
      400,
      'The restart failed: the container engine refused it.',
      'failed',
    ],
  ])('tell a step about %s (%s)', (reason, status, message, outcome) => {
    expect(
      containerOperationFailure('The restart', failure(reason, status)),
    ).toMatchObject({ message, outcome });
  });

  it('answer a request with a status and without the words of the engine', () => {
    for (const reason of ['not-found', 'refused', 'engine-away'] as const) {
      const refusal = containerRefusal(failure(reason, 500));
      expect(refusal).toMatchObject({
        status: reason === 'not-found' ? 404 : 409,
      });
      expect(publicFailureMessage(refusal)).not.toContain('secret');
    }
  });

  it('leave other errors as they are', () => {
    for (const error of [
      raw,
      new ConflictException('No.'),
      new TargetOperationError('No.', 'failed'),
    ]) {
      expect(containerOperationFailure('The restart', error)).toBe(error);
      expect(containerRefusal(error)).toBe(error);
    }
  });
});

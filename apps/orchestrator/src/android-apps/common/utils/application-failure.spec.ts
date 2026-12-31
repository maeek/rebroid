import { describe, it, expect } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { errorBody } from '../../../common/errors/error-body';
import { OperationDeadlineExceededError } from '../../../common/operation-deadline';
import { GuestCommandFailedException } from '../../../device-runtime/contracts/device-guest-shell.port';
import { AndroidApplicationLifecycleStage } from '../../contracts/android-application-status';
import {
  ApplicationFailureError,
  applicationFailure,
  failureFromError,
  runtimeExitFailureCode,
  settleFailure,
} from './application-failure';

describe('application failures', () => {
  it('classifies errors by type and keeps the raw text as technical detail', () => {
    expect(
      failureFromError(
        new ApplicationFailureError(
          'container_oom_killed',
          'Managed container exited with exit code 137.',
          137,
        ),
        'start',
      ),
    ).toMatchObject({
      code: 'container_oom_killed',
      operation: 'start',
      retryable: true,
      exitCode: 137,
      technical: 'Managed container exited with exit code 137.',
    });

    expect(
      failureFromError(
        new GuestCommandFailedException({
          message: 'Container command failed with exit code 2: setprop',
          command: ['setprop'],
          exitCode: 2,
          stdout: '',
          stderr: '',
        }),
        'provision',
      ),
    ).toMatchObject({
      code: 'container_command_failed',
      retryable: false,
      exitCode: 2,
    });

    expect(
      failureFromError(
        new ServiceUnavailableException(
          errorBody('container_engine_unavailable', 'Docker is down.'),
        ),
        'start',
      ).code,
    ).toBe('container_engine_unavailable');

    expect(
      failureFromError(new OperationDeadlineExceededError(), 'start').code,
    ).toBe('operation_timed_out');

    expect(
      failureFromError(
        new Error('Managed container exited with exit code 1.'),
        'start',
      ),
    ).toMatchObject({ code: 'unknown', retryable: true });
  });

  it('classifies a container that stopped on its own', () => {
    const exited = { exists: true, oomKilled: false, exitCode: 0 };
    expect(runtimeExitFailureCode(exited, true)).toBe(
      'startup_command_finished',
    );
    expect(runtimeExitFailureCode(exited, false)).toBe('container_exited');
    expect(runtimeExitFailureCode({ ...exited, exists: false }, true)).toBe(
      'container_missing',
    );
    expect(
      runtimeExitFailureCode(
        { ...exited, oomKilled: true, exitCode: 137 },
        false,
      ),
    ).toBe('container_oom_killed');
  });

  it('records the stage reached and keeps an unresolved earlier failure', () => {
    const earlier = {
      ...applicationFailure('container_oom_killed', 'runtime', 'OOM', 137),
      occurredAt: '2026-05-15T20:00:00.000Z',
    };
    const next = applicationFailure(
      'lifecycle_interrupted',
      'start',
      'Interrupted by a restart.',
    );

    expect(
      settleFailure(next, {
        lifecycleStage: AndroidApplicationLifecycleStage.AndroidBooting,
        failure: earlier,
      }),
    ).toMatchObject({
      stage: AndroidApplicationLifecycleStage.AndroidBooting,
      cause: {
        code: 'container_oom_killed',
        operation: 'runtime',
        technical: 'OOM',
        occurredAt: '2026-05-15T20:00:00.000Z',
      },
    });
  });
});

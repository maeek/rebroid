import { describe, it, expect } from 'vitest';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { containerExitedMessage } from './android-apps-status-message.utils';

describe('android apps status message utilities', () => {
  it('reports Docker OOM kills distinctly from generic exit code 137 failures', () => {
    expect(
      containerExitedMessage(
        { status: AndroidApplicationStatus.Running } as AndroidApplication,
        {
          exists: true,
          running: false,
          status: 'exited',
          exitCode: 137,
          oomKilled: true,
          error: null,
          finishedAt: '2026-05-31T17:11:31.000Z',
        },
      ),
    ).toBe(
      'Managed container exited with exit code 137. Docker reported that the container was OOM-killed.',
    );
  });
});

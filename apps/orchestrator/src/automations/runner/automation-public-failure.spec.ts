import { describe, it, expect } from 'vitest';
import { genericFailureMessage } from '../../common/errors/public-failure-message';
import { AutomationCommandFailure } from '../commands/automation-command-failure';
import { AutomationAuthorizationError } from './automation-run-authorization.service';
import { automationPublicFailure } from './automation-public-failure';

describe('automationPublicFailure', () => {
  it('keeps command failures and authorization errors', () => {
    expect(
      automationPublicFailure(
        new AutomationCommandFailure(
          'Timed out waiting for text.',
          'uncertain',
        ),
      ),
    ).toEqual({ message: 'Timed out waiting for text.', redacted: false });
    expect(
      automationPublicFailure(
        new AutomationAuthorizationError(
          'Workflow authorization timed out.',
          'request-1',
          'authorization_unavailable',
        ),
      ),
    ).toEqual({
      message: 'Workflow authorization timed out.',
      redacted: false,
    });
  });

  it('replaces upstream provider bodies', () => {
    expect(
      automationPublicFailure({
        error: { message: 'Incorrect API key provided: sk-abc' },
      }),
    ).toEqual({ message: genericFailureMessage, redacted: true });
  });
});

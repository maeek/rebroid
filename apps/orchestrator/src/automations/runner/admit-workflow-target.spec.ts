import { describe, it, expect, vi } from 'vitest';
import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { WorkflowTargetProvider } from '../../workflow-targets/contracts/workflow-targets.port';
import { needsOf } from '../testing/command-registry';
import { machine } from '../testing/virtual-machine-run-world';
import { admitWorkflowTarget } from './admit-workflow-target';
import { AutomationAuthorizationError } from './automation-run-authorization.service';

const definition = { spec: { steps: [] } } as never;
const request = {
  target: machine,
  ownerUserId: 'owner',
  definition,
  needsOf,
};

const admission = (
  authorizeBeforeAdmission: WorkflowTargetProvider['authorizeBeforeAdmission'],
  authorize = async () => ({ canUseInternet: false }),
) => {
  const order: string[] = [];
  const provider = {
    authorizeBeforeAdmission,
    admit: vi.fn(async () => {
      order.push('admit');
      return { targetHostId: machine.hostId };
    }),
  };
  const assertAllowed = vi.fn(async () => {
    order.push('authorize');
    return authorize();
  });
  return {
    order,
    provider,
    assertAllowed,
    admit: () =>
      admitWorkflowTarget(
        provider as never,
        { assertAllowed } as never,
        request,
        {},
      ),
  };
};

describe('admitting a target', () => {
  it('leaves the account to the provider unless the kind asks', async () => {
    const { admit, assertAllowed } = admission(undefined);
    await expect(admit()).resolves.toEqual({ targetHostId: machine.hostId });
    expect(assertAllowed).not.toHaveBeenCalled();
  });

  it('authorizes the account before anything looks for the target', async () => {
    const { admit, order, assertAllowed } = admission({ refused: 'Not you.' });
    await admit();
    expect(order).toEqual(['authorize', 'admit']);
    expect(assertAllowed).toHaveBeenCalledWith(
      'owner',
      definition,
      machine,
      { operation: 'attach' },
      undefined,
    );
  });

  it.each([
    [
      new AutomationAuthorizationError('No.', 'id', 'authorization_rejected'),
      new ConflictException('Not you.'),
    ],
    [
      new AutomationAuthorizationError(
        'The web service is away.',
        'id',
        'authorization_unreachable',
      ),
      new ServiceUnavailableException('The web service is away.'),
    ],
  ])(
    'says why it was refused, and does not look',
    async (failure, expected) => {
      const { admit, provider } = admission(
        { refused: 'Not you.' },
        async () => {
          throw failure;
        },
      );
      await expect(admit()).rejects.toMatchObject({
        constructor: expected.constructor,
        message: expected.message,
      });
      expect(provider.admit).not.toHaveBeenCalled();
    },
  );
});

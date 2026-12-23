import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type {
  AdmitTarget,
  WorkflowTargetProvider,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationAuthorizationError,
  type AutomationRunAuthorizationService,
} from './automation-run-authorization.service';
import type { AutomationRunTargetOptions } from './automation-runner-options';
import { targetAuthorizationOf } from './automation-target-request';

/** Has the provider check a target, after the account where the kind asks for that. */
export const admitWorkflowTarget = async (
  provider: WorkflowTargetProvider,
  authorization: Pick<AutomationRunAuthorizationService, 'assertAllowed'>,
  request: AdmitTarget,
  grants: Pick<AutomationRunTargetOptions, 'apiGrant' | 'assertWebhookGrant'>,
) => {
  const { authorizeBeforeAdmission } = provider;
  if (authorizeBeforeAdmission) {
    try {
      await targetAuthorizationOf(authorization, request, grants).authorize({
        operation: 'attach',
      });
    } catch (error) {
      if (!(error instanceof AutomationAuthorizationError)) throw error;
      if (error.code === 'authorization_rejected')
        throw new ConflictException(authorizeBeforeAdmission.refused, {
          cause: error,
        });
      throw new ServiceUnavailableException(error.message, { cause: error });
    }
  }
  return provider.admit(request);
};

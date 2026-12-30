import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import type {
  TargetAuthorization,
  WorkflowTarget,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { storedTargetColumns } from '@rebroid/core/automation/stored-target';
import type { AutomationRunAuthorizationService } from './automation-run-authorization.service';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from './automation-runner-options';

/** The target that the options of a run name. */
export const workflowTargetOf = (
  targetDeviceId: string,
  options: AutomationRunTargetOptions,
): WorkflowTarget => {
  if (options.targetKind === 'virtual-machine')
    return {
      kind: 'virtual-machine',
      hostId: options.targetHostId ?? '',
      uuid: targetDeviceId,
    };
  if (options.targetKind === 'container-workspace')
    return { kind: 'container-workspace', id: targetDeviceId };
  if (options.targetKind === 'container')
    return {
      kind: 'container',
      name: targetDeviceId,
      ...(options.targetAttachmentId && { id: options.targetAttachmentId }),
    };
  return {
    kind: 'device',
    id: targetDeviceId,
    external: options.targetKind === 'external',
    attachmentId: options.targetAttachmentId,
    profileMode: options.targetProfileMode,
    profileName: options.targetProfileName,
    currentProfileOnly: options.currentProfileOnly,
    startIfNeeded:
      options.startPolicy === AutomationRunStartPolicy.StartIfNeeded,
  };
};

/** Names a machine that is not a device in the options of a run. */
export const machineRunOptions = (
  target: Exclude<WorkflowTargetRef, { kind: 'device' }>,
): AutomationRunTargetOptions => {
  const { targetKind, ...columns } = storedTargetColumns(target);
  return {
    ...columns,
    ...(targetKind && { targetKind }),
    ...(target.kind === 'container' &&
      target.id && { targetAttachmentId: target.id }),
  };
};

/** Authorizes a run for its account, definition and target, and for the API token or webhook behind it. */
export const targetAuthorizationOf = (
  authorization: Pick<AutomationRunAuthorizationService, 'assertAllowed'>,
  run: {
    ownerUserId: string;
    target: WorkflowTarget;
    definition: AutomationDefinition;
  },
  {
    apiGrant,
    assertWebhookGrant,
  }: Pick<AutomationRunTargetOptions, 'apiGrant' | 'assertWebhookGrant'>,
): TargetAuthorization => ({
  authorize: (request, signal) =>
    authorization.assertAllowed(
      run.ownerUserId,
      run.definition,
      run.target.kind === 'device' ? run.target.id : run.target,
      {
        ...request,
        ...(assertWebhookGrant && { webhook: true as const }),
        ...(apiGrant && { apiTokenId: apiGrant.apiTokenId }),
      },
      signal,
    ),
  assertWebhookGrant: async () => {
    await assertWebhookGrant?.();
  },
  revocable: Boolean(apiGrant || assertWebhookGrant),
});

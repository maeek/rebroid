import type { AssistantMark } from '@rebroid/core/access/assistant-mark';
import { ConflictException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import { maxWorkflowInputs } from '@rebroid/core/automation/workflow-inputs';
import {
  workflowInputKeyPatternField,
  workflowInputValueField,
} from '@rebroid/core/contracts/automations';
import type {
  CreateWebhookListener,
  WebhookMachine,
} from '@rebroid/core/contracts/workflow-webhooks';
import { z } from 'zod';
import { errorBody } from '../../common/errors/error-body';
import { WorkflowInputsError } from '../definition/workflow-inputs';
import { requestedTarget } from '../services/requested-target';
import { storedTargetColumns } from '@rebroid/core/automation/stored-target';

const identifier = z.string().min(1).max(200);
const pointer = z
  .string()
  .max(512)
  .regex(/^(?:\/(?:[^~/]|~[01])*)*$/);
const valuesSchema = z
  .record(workflowInputKeyPatternField, workflowInputValueField)
  .refine((v) => Object.keys(v).length <= maxWorkflowInputs);
export const workflowReviewConflict = () =>
  new ConflictException(
    errorBody(
      'webhook_workflow_changed',
      'Workflow changed. Reload and review its inputs before saving.',
    ),
  );

/** What a listener keeps in its JSON. The kind and the host of the machine are columns. */
export const listenerConfigSchema = z.strictObject({
  workflowId: identifier,
  /** The UUID of a virtual machine, or the id of the workflow without a machine. */
  targetDeviceId: identifier,
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().trim().min(1).max(64).optional(),
  startPolicy: z.enum(['require-running', 'start-if-needed']),
  values: valuesSchema.optional(),
  mappings: z
    .record(workflowInputKeyPatternField, pointer)
    .refine((value) => Object.keys(value).length <= 32),
});

export type ListenerConfig = z.infer<typeof listenerConfigSchema>;
/** A listener with its machine, ready to be checked and saved. */
export type ListenerDraft = ListenerConfig &
  Pick<CreateWebhookListener, 'workflowRevision' | 'secretChanges'> & {
    target: WorkflowTargetRef | null;
  };
export interface StoredListener extends ListenerConfig {
  /** Null for a workflow that runs without a machine. */
  target: WorkflowTargetRef | null;
  revision: number;
  inputSecretsJson: string;
  id: string;
  definitionHash: string;
  changedByAssistants: AssistantMark | null;
}
type ListenerMachine = Pick<
  ListenerConfig,
  'targetDeviceId' | 'profileMode' | 'profileName' | 'startPolicy'
> & { target: WorkflowTargetRef };

/** The machine that a checked request names. Undefined when a patch leaves it as it is. */
export const listenerMachine = (
  request: WebhookMachine,
): ListenerMachine | undefined => {
  const target = requestedTarget(request);
  if (!target) return undefined;
  const { targetDeviceId } = storedTargetColumns(target);
  const { profileMode, profileName, startPolicy = 'require-running' } = request;
  return { target, targetDeviceId, profileMode, profileName, startPolicy };
};

export function listenerConfig(listener: ListenerConfig): ListenerConfig {
  const {
    workflowId,
    targetDeviceId,
    profileMode,
    profileName,
    startPolicy,
    mappings,
    values,
  } = listener;
  return {
    workflowId,
    targetDeviceId,
    profileMode,
    profileName,
    startPolicy,
    mappings,
    values,
  };
}
export const hashWebhookValue = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export function requestFingerprint(
  secret: string,
  raw: string,
  method: string,
) {
  const hmac = createHmac('sha256', secret);
  // Preserve fingerprints issued before POST-only webhooks supported other methods.
  if (method !== 'POST') hmac.update(method).update('\0');
  return hmac.update(raw).digest('hex');
}

export function mapDeliveryInputs(
  mappings: Record<string, string>,
  body: unknown,
) {
  const inputs: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const [name, path] of Object.entries(mappings)) {
    let value = body;
    for (const segment of path.split('/').slice(1)) {
      const key = segment.replace(/~1/g, '/').replace(/~0/g, '~');
      if (
        !value ||
        typeof value !== 'object' ||
        !Object.hasOwn(value, key) ||
        (Array.isArray(value) && !/^(?:0|[1-9][0-9]*)$/.test(key))
      ) {
        value = undefined;
        break;
      }
      value = (value as Record<string, unknown>)[key];
    }
    if (value === undefined) continue;
    if (typeof value !== 'string')
      throw new WorkflowInputsError('Mapped workflow inputs must be strings.');
    inputs[name] = value;
  }
  return inputs;
}

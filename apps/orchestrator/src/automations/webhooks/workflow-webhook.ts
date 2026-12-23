import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import {
  workflowTargetSchema,
  type WorkflowTargetRef,
} from '@rebroid/core/automation/targets';
import { webhookMethods } from '@rebroid/core/automation/webhook';
import {
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  workflowInputKeyPattern,
} from '@rebroid/core/automation/workflow-inputs';
import { z } from 'zod';
import { errorBody } from '../../common/errors/error-body';
import { requestedTarget } from '../services/requested-target';
import { storedTargetColumns } from '../services/stored-target';

export const allowedMethodsSchema = z
  .array(z.enum(webhookMethods))
  .min(1)
  .max(webhookMethods.length)
  .refine((methods) => new Set(methods).size === methods.length);
export const webhookExpirySchema = z.iso.datetime({ offset: true }).nullable();
export const webhookSettingsSchema = z
  .strictObject({
    allowedMethods: allowedMethodsSchema.optional(),
    expiresAt: webhookExpirySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export type WebhookSettings = z.infer<typeof webhookSettingsSchema>;

const identifier = z.string().min(1).max(200);
const pointer = z
  .string()
  .max(512)
  .regex(/^(?:\/(?:[^~/]|~[01])*)*$/);
const inputKey = z.string().regex(workflowInputKeyPattern);
const valuesSchema = z
  .record(inputKey, z.string().max(maxWorkflowInputValueLength))
  .refine((v) => Object.keys(v).length <= maxWorkflowInputs);
const changesSchema = z
  .record(
    inputKey,
    z.string().min(1).max(maxWorkflowInputValueLength).nullable(),
  )
  .refine((v) => Object.keys(v).length <= maxWorkflowInputs);
const workflowRevision = z.int().nonnegative();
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
  /** The UUID of a virtual machine. */
  targetDeviceId: identifier,
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().trim().min(1).max(64).optional(),
  startPolicy: z.enum(['require-running', 'start-if-needed']),
  values: valuesSchema.optional(),
  mappings: z
    .record(inputKey, pointer)
    .refine((value) => Object.keys(value).length <= 32),
});

const { mappings, profileMode, profileName, startPolicy } =
  listenerConfigSchema.shape;
/** A machine as a request names it, in `target` or as a device by its id, with what a run may choose for a device. */
const requestedMachine = {
  target: workflowTargetSchema.optional(),
  targetDeviceId: identifier.optional(),
  profileMode,
  profileName,
  startPolicy: startPolicy.optional(),
};
type RequestedMachine = z.infer<z.ZodObject<typeof requestedMachine>>;

const isOneMachine = ({
  target,
  targetDeviceId,
  profileMode,
  profileName,
  startPolicy,
}: RequestedMachine) => {
  if (Boolean(target) === Boolean(targetDeviceId)) return false;
  if (!target || target.kind === 'device') return startPolicy !== undefined;
  return !profileMode && !profileName && startPolicy !== 'start-if-needed';
};
const namesNoMachine = (value: RequestedMachine) =>
  Object.keys(requestedMachine).every(
    (key) => value[key as keyof RequestedMachine] === undefined,
  );

export const webhookListenerSchema = z
  .strictObject({
    workflowRevision,
    workflowId: identifier,
    ...requestedMachine,
    values: valuesSchema.optional(),
    secretChanges: changesSchema.optional(),
    mappings,
  })
  .refine(isOneMachine);

/** A patch that names a machine replaces everything the listener keeps about it. */
export const listenerPatchSchema = z
  .strictObject({
    workflowRevision,
    revision: z.number().int().positive(),
    ...requestedMachine,
    mappings: mappings.optional(),
    values: valuesSchema.optional(),
    secretChanges: changesSchema.optional(),
  })
  .refine((value) => namesNoMachine(value) || isOneMachine(value));
export type ListenerPatch = z.infer<typeof listenerPatchSchema>;
export function parseWebhook<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException('Invalid webhook configuration.');
  return result.data;
}

export type NewListener = z.infer<typeof webhookListenerSchema>;
export type ListenerConfig = z.infer<typeof listenerConfigSchema>;
/** A listener with its machine, ready to be checked and saved. */
export type ListenerDraft = ListenerConfig &
  Pick<NewListener, 'workflowRevision' | 'secretChanges'> & {
    target: WorkflowTargetRef;
  };
export interface StoredListener extends ListenerConfig {
  target: WorkflowTargetRef;
  revision: number;
  inputSecretsJson: string;
  id: string;
  definitionHash: string;
}
type ListenerMachine = Pick<
  ListenerConfig,
  'targetDeviceId' | 'profileMode' | 'profileName' | 'startPolicy'
> & { target: WorkflowTargetRef };

/** The machine that a checked request names. Undefined when a patch leaves it as it is. */
export const listenerMachine = (
  request: RequestedMachine,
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
export const webhookOutcomeStatuses = [
  'queued',
  'target_busy',
  'invalid_inputs',
  'workflow_changed',
  'unavailable',
] as const;
export interface WebhookOutcome {
  targetDeviceId?: string;
  /** Set for a machine that is not a device. */
  target?: WorkflowTargetRef;
  /** Why the machine was unavailable, as a schedule keeps it. */
  reason?: string;
  listenerId: string;
  workflowId: string;
  status: (typeof webhookOutcomeStatuses)[number];
  runId?: string;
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
      throw new BadRequestException('Mapped workflow inputs must be strings.');
    inputs[name] = value;
  }
  return inputs;
}

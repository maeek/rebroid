import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { webhookMethods } from '@rebroid/core/automation/webhook';
import {
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  workflowInputKeyPattern,
} from '@rebroid/core/automation/workflow-inputs';
import { z } from 'zod';
import { errorBody } from '../../common/errors/error-body';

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

export const webhookListenerSchema = z.strictObject({
  workflowRevision,
  workflowId: identifier,
  targetDeviceId: identifier,
  profileMode: z.enum(['persistent', 'temporary']).optional(),
  profileName: z.string().trim().min(1).max(64).optional(),
  startPolicy: z.enum(['require-running', 'start-if-needed']),
  values: valuesSchema.optional(),
  secretChanges: changesSchema.optional(),
  mappings: z
    .record(inputKey, pointer)
    .refine((value) => Object.keys(value).length <= 32),
});

export const listenerPatchSchema = z.strictObject({
  workflowRevision,
  revision: z.number().int().positive(),
  mappings: webhookListenerSchema.shape.mappings.optional(),
  values: valuesSchema.optional(),
  secretChanges: changesSchema.optional(),
});
export type ListenerPatch = z.infer<typeof listenerPatchSchema>;
export function parseWebhook<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException('Invalid webhook configuration.');
  return result.data;
}

export type NewListener = z.infer<typeof webhookListenerSchema>;
export type ListenerConfig = Omit<NewListener, 'workflowRevision'>;
export interface StoredListener extends Omit<ListenerConfig, 'secretChanges'> {
  revision: number;
  inputSecretsJson: string;
  id: string;
  definitionHash: string;
}
export function listenerConfig(
  listener: Omit<ListenerConfig, 'secretChanges'>,
): Omit<ListenerConfig, 'secretChanges'> {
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

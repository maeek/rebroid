import type { AssistantMark } from '@rebroid/core/access/assistant-mark';
import {
  webhookOutcomeSchema,
  type WebhookOutcome,
} from '@rebroid/core/contracts/workflow-webhooks';
import { z } from 'zod';
import {
  webhookMethods,
  type WebhookMethod,
} from '@rebroid/core/automation/webhook';
import {
  type StoredListener,
  type ListenerConfig,
  listenerConfigSchema,
} from '../webhooks/workflow-webhook';
import { type WorkflowTargetRef } from '@rebroid/core/automation/targets';
import {
  storedMachineOf,
  type StoredTarget,
} from '@rebroid/core/automation/stored-target';

/** Row shapes and stored-JSON readers for the workflow webhook tables. */

export interface WebhookEndpointRow {
  id: string;
  ownerUserId: string;
  name: string;
  enabled: number;
  generation: number;
  allowedMethodsJson: string;
  expiresAt: number | null;
}
export type ListenerView = Omit<ListenerConfig, 'targetDeviceId'> & {
  /** Missing when the workflow runs without a machine, as its id then is. */
  target?: WorkflowTargetRef;
  targetDeviceId?: string;
  id: string;
  revision: number;
  configuredSecrets: string[];
  needsReview: boolean;
  changedByAssistant?: true;
};
export interface ListenerRow extends StoredTarget {
  id: string;
  configJson: string;
  inputSecretsJson: string;
  revision: number;
  definitionHash: string;
  changedByAssistants: AssistantMark | null;
}
export interface ListenerViewRow extends Pick<
  ListenerRow,
  'id' | 'revision' | 'configJson' | 'changedByAssistants' | keyof StoredTarget
> {
  endpointId: string;
  configuredKeysJson: string;
  definitionHash: string;
  definitionJson: string;
  workflowName: string;
}

// Saved configs also carry the workflow revision they were reviewed against.
export const savedListenerConfigSchema: z.ZodType<ListenerConfig> =
  z.looseObject(listenerConfigSchema.shape);
export const allowedMethodsSchema: z.ZodType<WebhookMethod[]> = z.array(
  z.enum(webhookMethods),
);
export const namesSchema = z.array(z.string());
export const outcomesSchema = z.array(webhookOutcomeSchema);

/** Parses JSON stored in a webhook column, failing loudly when it is malformed. */
export function readStored<T>(
  schema: z.ZodType<T>,
  json: string,
  column: string,
): T {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error(`Stored webhook ${column} is not valid JSON.`);
  }
  const result = schema.safeParse(value);
  if (!result.success)
    throw new Error(`Stored webhook ${column} has an invalid shape.`);
  return result.data;
}

export function readListener({
  configJson,
  targetKind,
  targetHostId,
  targetDeviceId,
  ...binding
}: ListenerRow): StoredListener {
  return {
    ...readStored(savedListenerConfigSchema, configJson, 'listener config'),
    target: storedMachineOf({ targetKind, targetHostId, targetDeviceId }),
    ...binding,
  };
}
export interface ListenerWrite {
  listenerId: string;
  config: ListenerConfig;
  /** Null for a workflow that runs without a machine. */
  target: WorkflowTargetRef | null;
  definitionHash: string;
  inputSecretsJson: string;
  workflowRevision: number;
  changedByAssistants: AssistantMark | null;
}
export interface DeliveryRecord {
  id: string;
  endpointId: string;
  owner: string;
  requestId: string;
  key: string | null;
  fingerprint: string | null;
  outcomes: WebhookOutcome[];
}
export interface DeliveryRow {
  id: string;
  createdAt: number;
  outcomesJson: string;
  fingerprint: string | null;
}

export const isoTime = (time: number | null) =>
  time === null ? null : new Date(time).toISOString();

/** Deliveries are kept, and idempotency keys honoured, for one day. */
export const deliveryRetentionMs = 24 * 60 * 60 * 1000;

import { ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import {
  openSecret,
  sealedSecretSchema,
  sealSecret,
} from '../../database/secret-envelope';
import { loadWorkflowKeyring } from '../../database/workflow-keyring';
import { hashWebhookValue } from '../webhooks/workflow-webhook';
import { errorBody } from '../../common/errors/error-body';

/** Webhook URL capabilities are sealed with the workflow keyring, bound to owner, endpoint and digest. */
const capabilityContext = (owner: string, id: string, digest: string) => [
  'webhook-capability-v1',
  owner,
  id,
  digest,
];

const webhookKeyUnavailable = () =>
  new ServiceUnavailableException(
    errorBody(
      'webhook_key_unavailable',
      'The webhook encryption key is unavailable or the saved URL could not be opened.',
    ),
  );

export async function issueCapability(
  db: EntityManager,
  owner: string,
  id: string,
) {
  const capability = randomBytes(32).toString('base64url');
  const digest = hashWebhookValue(capability);
  try {
    await loadWorkflowKeyring(db);
    const sealed = sealSecret(capabilityContext(owner, id, digest), capability);
    return { capability, digest, sealedCapability: JSON.stringify(sealed) };
  } catch {
    throw webhookKeyUnavailable();
  }
}

/** Opens a sealed capability so its owner can copy the webhook URL again. */
export async function openCapability(
  manager: EntityManager,
  owner: string,
  id: string,
  digest: string,
  sealedCapability: string,
) {
  try {
    await loadWorkflowKeyring(manager);
    const sealed = sealedSecretSchema.parse(JSON.parse(sealedCapability));
    return openSecret(capabilityContext(owner, id, digest), sealed);
  } catch {
    throw webhookKeyUnavailable();
  }
}

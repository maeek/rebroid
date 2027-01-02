import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AutomationAiProvider } from '../ai-provider/contracts/ai-provider';
import { errorBody } from '../common/errors/error-body';
import {
  openSecret,
  sealSecret,
  sealedSecretSchema,
  type SealedSecret,
} from '../database/secret-envelope';
import { workflowEncryptionKeys } from '../database/workflow-keyring';
import { MASKED_API_KEY } from './ai-provider-defaults';
import { text } from './ai-provider-values';

/**
 * An API key as the settings hold it: sealed with the orchestrator keyring. A
 * string is a plain key of an earlier release that waits for a start with a keyring.
 */
type StoredAiProviderKey = SealedSecret | string | null;

/** A provider as the settings hold it. Only `openAiProvider` makes one that can be called. */
export type StoredAiProvider = Omit<AutomationAiProvider, 'apiKey'> & {
  apiKey?: StoredAiProviderKey;
};

const context = (providerId: string) => ['ai-provider', providerId, 'api-key'];

const keyUnavailable = (message: string) =>
  new ServiceUnavailableException(errorBody('ai_key_unavailable', message));

/** A stored key as read from the settings file. */
export const readStoredKey = (value: unknown): StoredAiProviderKey =>
  typeof value === 'object'
    ? (sealedSecretSchema.safeParse(value).data ?? null)
    : text(value) || null;

/** Seals a key under the id of its provider. A 503 without a keyring, so that no plain key is stored. */
export const sealAiProviderKey = (providerId: string, key: string | null) => {
  if (!key) return null;
  if (!workflowEncryptionKeys())
    throw keyUnavailable(
      'The encryption keyring is unavailable, so an API key cannot be stored.',
    );
  return sealSecret(context(providerId), key);
};

/**
 * The provider with its key in plain form, for one request. A 503 without a keyring, or when it does not open the
 * key. A provider that has no key, such as a local one, needs no keyring.
 */
export const openAiProvider = (
  provider: StoredAiProvider,
): AutomationAiProvider => {
  const { apiKey } = provider;
  if (!apiKey) return { ...provider, apiKey: null };
  if (!workflowEncryptionKeys())
    throw keyUnavailable(
      'The encryption keyring is unavailable, so the API key cannot be read.',
    );
  if (typeof apiKey === 'string') return { ...provider, apiKey };
  try {
    return { ...provider, apiKey: openSecret(context(provider.id), apiKey) };
  } catch {
    throw keyUnavailable(
      `The keyring does not open the API key of "${provider.label}". Enter the key again.`,
    );
  }
};

/** The server that gets the key. */
const serverOf = (baseUrl: string) =>
  URL.canParse(baseUrl) ? new URL(baseUrl).origin : baseUrl;

/**
 * The key after an edit. An omitted or masked key stays the same, but only for
 * the same server: a key that nobody can read must not go to another one.
 */
export const updatedAiProviderKey = (
  provider: StoredAiProvider,
  next: { id: string; baseUrl: string },
  nextKey: string | null | undefined,
): StoredAiProviderKey => {
  if (nextKey !== undefined && nextKey !== MASKED_API_KEY)
    return sealAiProviderKey(next.id, text(nextKey) || null);
  if (!provider.apiKey) return null;
  if (serverOf(next.baseUrl) !== serverOf(provider.baseUrl))
    throw new BadRequestException(
      errorBody(
        'ai_key_required',
        'Enter the API key again, because the base URL leads to another server.',
        { fields: ['apiKey'] },
      ),
    );
  if (next.id === provider.id) return provider.apiKey;
  // The seal names the provider, so a new id needs a new one.
  return sealAiProviderKey(next.id, openAiProvider(provider).apiKey ?? null);
};

export const hasPlainKey = ({ apiKey }: StoredAiProvider) =>
  typeof apiKey === 'string';

export const sealPlainKey = (provider: StoredAiProvider): StoredAiProvider =>
  typeof provider.apiKey === 'string'
    ? { ...provider, apiKey: sealAiProviderKey(provider.id, provider.apiKey) }
    : provider;

import { createHash } from 'node:crypto';
import {
  openAiBillingCodes,
  type OpenAiBillingCode,
} from '@rebroid/core/automation/ai-provider-billing';
import { z } from 'zod';
import { readBoundedProviderText } from './ai-provider-http';
import type { AutomationAiProvider } from './contracts/ai-provider';

interface OpenAiBillingIssue {
  code: OpenAiBillingCode;
  observedAt: string;
}

const billingCodes = z.enum(openAiBillingCodes);
const errorFields = z.object({
  code: z.unknown().optional(),
  type: z.unknown().optional(),
});
const errorEnvelope = z.object({ error: errorFields });
/**
 * Latest billing rejection per OpenAI connection, keyed by a hash of the
 * provider id, URL and key. It is process-wide on purpose: every request path
 * (automations, health checks, settings) observes the same connections, and
 * the settings response reports what any of them saw. It holds at most
 * `maximum` entries and evicts the least recently recorded one.
 */
class OpenAiBillingIssues {
  private readonly issues = new Map<string, OpenAiBillingIssue>();

  constructor(private readonly maximum: number) {}

  get(key: string) {
    return this.issues.get(key);
  }

  record(key: string, code: OpenAiBillingCode) {
    this.issues.delete(key);
    this.issues.set(key, { code, observedAt: new Date().toISOString() });
    const oldest = this.issues.keys().next().value;
    if (this.issues.size > this.maximum && oldest !== undefined) {
      this.issues.delete(oldest);
    }
  }

  clear(key: string) {
    this.issues.delete(key);
  }
}

const billingIssues = new OpenAiBillingIssues(256);

const connectionKey = (provider: AutomationAiProvider) =>
  createHash('sha256')
    .update(JSON.stringify([provider.id, provider.baseUrl, provider.apiKey]))
    .digest('hex');

export const getOpenAiBillingIssue = (provider: AutomationAiProvider) =>
  billingIssues.get(connectionKey(provider));

export const openAiBillingError = (value: unknown) => {
  const envelope = errorEnvelope.safeParse(value);
  const fields = errorFields.safeParse(
    envelope.success ? envelope.data.error : value,
  );
  if (!fields.success) return undefined;
  const code = billingCodes.safeParse(fields.data.code);
  if (code.success) return new OpenAiBillingError(code.data);
  if (fields.data.type === 'insufficient_quota') {
    return new OpenAiBillingError('insufficient_quota');
  }
};

class OpenAiBillingError extends Error {
  constructor(readonly code: OpenAiBillingCode) {
    super(`OpenAI rejected the model request (${code}).`);
  }
}

const readBillingError = async (response: Response) => {
  try {
    const text = await readBoundedProviderText(response.clone(), 8_192);
    return openAiBillingError(JSON.parse(text) as unknown);
  } catch {
    // The request's original consumer handles malformed bodies and read failures.
    return undefined;
  }
};

export const observeOpenAiBilling =
  <T>(
    provider: AutomationAiProvider,
    consume: (response: Response) => Promise<T>,
  ) =>
  async (response: Response) => {
    const key = connectionKey(provider);
    if (response.status === 429) {
      const error = await readBillingError(response);
      if (error) billingIssues.record(key, error.code);
    }
    try {
      const result = await consume(response);
      if (response.ok) billingIssues.clear(key);
      return result;
    } catch (error) {
      if (error instanceof OpenAiBillingError)
        billingIssues.record(key, error.code);
      throw error;
    }
  };

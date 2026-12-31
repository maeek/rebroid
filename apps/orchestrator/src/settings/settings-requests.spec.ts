import { it, expect } from 'vitest';
import { createAiProviderSchema } from '@rebroid/core/contracts/ai-providers';
import { validateRequest } from '../common/testing/validate-request';

it('does not repeat a refused API key', async () => {
  const apiKey = 'sk-private-marker'.repeat(200);
  const error = await validateRequest(createAiProviderSchema, {
    id: 'primary',
    label: 'Primary',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey,
    models: [],
    enabled: true,
  }).catch((reason: unknown) => reason);
  expect(error).toMatchObject({
    status: 400,
    response: { fields: ['apiKey'] },
  });
  expect(JSON.stringify(error)).not.toContain('sk-private-marker');
});

import {
  createAiProviderSchema,
  updateAiProviderSchema,
} from '@rebroid/core/contracts/ai-providers';
import { updateOrchestratorSettingsSchema } from '@rebroid/core/contracts/orchestrator-settings';
import { validateRequest } from '../common/testing/validate-request';

const refusal = (fields: string[]) => ({ status: 400, response: { fields } });

it('names the settings that an update may not have', async () => {
  await expect(
    validateRequest(updateOrchestratorSettingsSchema, {
      maxApkUploadSizeMb: null,
      services: { ocr: { endpoint: 'ftp://ocr.example' } },
      defaultScrcpyTransport: 'websocket',
    }),
  ).rejects.toMatchObject(
    refusal(['maxApkUploadSizeMb', 'services', 'defaultScrcpyTransport']),
  );
});

it('refuses a provider with a billing issue by the name of the field', async () => {
  await expect(
    validateRequest(updateAiProviderSchema, {
      enabled: true,
      billingIssue: { code: 'insufficient_quota' },
    }),
  ).rejects.toMatchObject(refusal(['billingIssue']));
});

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
  expect(error).toMatchObject(refusal(['apiKey']));
  expect(JSON.stringify(error)).not.toContain('sk-private-marker');
});

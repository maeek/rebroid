import {
  buildChatRequestBody,
  deviceControllerResponseMode,
  isOfficialOpenAiProvider,
  providerAssistantMessage,
  providerModelsEndpoint,
  withProviderChatResponse,
} from './ai-provider-request';
import { getOpenAiBillingIssue } from './openai-billing';
import type {
  AutomationAiProvider,
  AutomationAiProviderModel,
} from './contracts/ai-provider';

const provider = (
  overrides: Partial<AutomationAiProvider> = {},
): AutomationAiProvider => ({
  id: 'provider',
  label: 'Provider',
  kind: 'openai-compatible',
  protocol: 'openai-chat-completions',
  serverFlavor: 'auto',
  baseUrl: 'http://llm.test',
  apiKey: null,
  models: [],
  enabled: true,
  ...overrides,
});

const model = (
  overrides: Partial<AutomationAiProviderModel> = {},
): AutomationAiProviderModel => ({
  id: 'model-1',
  label: 'Model',
  roles: ['controller'],
  settings: {},
  enabled: true,
  defaultFor: [],
  ...overrides,
});

const openAi = provider({
  kind: 'openai',
  serverFlavor: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: 'sk-test',
});

afterEach(() => jest.restoreAllMocks());

describe('provider endpoints', () => {
  it.each([
    [provider(), 'http://llm.test/models'],
    [provider({ baseUrl: 'http://llm.test/v1/' }), 'http://llm.test/v1/models'],
    [provider({ serverFlavor: 'llama-cpp' }), 'http://llm.test/v1/models'],
    [provider({ kind: 'ollama' }), 'http://llm.test/v1/models'],
    [
      provider({ kind: 'ollama', protocol: 'ollama-native-chat' }),
      'http://llm.test/api/tags',
    ],
    [openAi, 'https://api.openai.com/v1/models'],
  ])('lists models for %#', (value, endpoint) => {
    expect(providerModelsEndpoint(value)).toBe(endpoint);
  });

  it('recognizes only the official OpenAI endpoint', () => {
    expect(isOfficialOpenAiProvider(openAi)).toBe(true);
    expect(
      isOfficialOpenAiProvider({ ...openAi, baseUrl: 'https://proxy.test' }),
    ).toBe(false);
    expect(
      isOfficialOpenAiProvider({ ...openAi, kind: 'openai-compatible' }),
    ).toBe(false);
  });
});

describe('deviceControllerResponseMode', () => {
  it('prefers structured output, then tools', () => {
    expect(
      deviceControllerResponseMode(
        model({ capabilities: { structuredOutput: true } }),
      ),
    ).toBe('schema');
    expect(deviceControllerResponseMode(model())).toBe('tool');
    expect(
      deviceControllerResponseMode(model({ capabilities: { tools: false } })),
    ).toBeNull();
  });
});

describe('buildChatRequestBody', () => {
  const messages = [{ role: 'user' as const, content: 'Hello' }];

  it('sends sampling and thinking controls to compatible servers', () => {
    expect(
      buildChatRequestBody({
        provider: provider(),
        model: model({
          settings: {
            temperature: 0.5,
            topP: 0.9,
            thinkingMode: 'bounded',
            reasoningBudgetTokens: 64,
          },
        }),
        messages,
        tools: [{ type: 'function' }],
        responseFormat: { type: 'json_schema', schema: { type: 'object' } },
      }),
    ).toEqual({
      model: 'model-1',
      messages,
      tools: [{ type: 'function' }],
      tool_choice: 'auto',
      parallel_tool_calls: false,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'structured_response',
          strict: true,
          schema: { type: 'object' },
        },
      },
      stream: false,
      temperature: 0.5,
      top_p: 0.9,
      reasoning_format: 'deepseek',
      reasoning_budget: 64,
    });
  });

  it('omits sampling controls for OpenAI and disables reasoning for tool calls on gpt-5.6', () => {
    const body = buildChatRequestBody({
      provider: openAi,
      model: model({ id: 'gpt-5.6-mini', settings: { temperature: 1 } }),
      messages,
      tools: [{ type: 'function' }],
      responseFormat: { type: 'json_object' },
      stream: true,
    });
    expect(body).toMatchObject({
      response_format: { type: 'json_object' },
      reasoning_effort: 'none',
      stream: true,
    });
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('top_p');
  });

  it('maps messages, images and options to the native Ollama format', () => {
    const body = buildChatRequestBody({
      provider: provider({ kind: 'ollama', protocol: 'ollama-native-chat' }),
      model: model({
        settings: {
          numCtx: 4096,
          seed: 7,
          topK: null,
          keepAlive: '5m',
          thinkingMode: 'disabled',
        },
      }),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Look' },
            {
              type: 'image_url',
              image_url: { url: 'data:image/png;base64,AAAA' },
            },
          ],
        },
      ],
      responseFormat: { type: 'json_schema', schema: { type: 'object' } },
    });
    expect(body).toEqual({
      model: 'model-1',
      messages: [{ role: 'user', content: 'Look', images: ['AAAA'] }],
      format: { type: 'object' },
      stream: false,
      options: { temperature: 0.2, num_ctx: 4096, seed: 7 },
      keep_alive: '5m',
      think: false,
    });
  });
});

describe('providerAssistantMessage', () => {
  it('reads OpenAI choices and Ollama messages', () => {
    expect(
      providerAssistantMessage({ choices: [{ message: { content: 'a' } }] }),
    ).toEqual({ content: 'a' });
    expect(providerAssistantMessage({ message: { content: 'b' } })).toEqual({
      content: 'b',
    });
    expect(providerAssistantMessage('invalid')).toBeNull();
  });
});

describe('withProviderChatResponse', () => {
  it('posts the request body with provider headers', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ ok: true }));
    await withProviderChatResponse(
      {
        provider: provider({ apiKey: 'key' }),
        model: model(),
        messages: [{ role: 'user', content: 'Hi' }],
      },
      { timeoutMs: 1_000 },
      async (response) => response.json(),
    );
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://llm.test/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ authorization: 'Bearer key' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: 'model-1',
      stream: false,
    });
  });

  it('records and clears OpenAI billing rejections for the connection', async () => {
    const connection = { ...openAi, id: 'billing-test' };
    const request = {
      provider: connection,
      model: model(),
      messages: [{ role: 'user' as const, content: 'Hi' }],
    };
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json(
          { error: { type: 'insufficient_quota' } },
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(Response.json({}));

    await withProviderChatResponse(
      request,
      {},
      async (response) => response.status,
    );
    expect(getOpenAiBillingIssue(connection)).toMatchObject({
      code: 'insufficient_quota',
    });
    expect(
      getOpenAiBillingIssue({ ...connection, apiKey: 'sk-other' }),
    ).toBeUndefined();

    await withProviderChatResponse(
      request,
      {},
      async (response) => response.status,
    );
    expect(getOpenAiBillingIssue(connection)).toBeUndefined();
  });
});

import { describe, it, expect, vi } from 'vitest';
import type { ChatMessage } from './ai-provider-request';
import type { AutomationAiProvider } from './contracts/ai-provider';
import {
  consumeOpenAiResponsesStream,
  withOpenAiResponsesStream,
  type OpenAiResponsesHistory,
} from './openai-responses';

const provider: AutomationAiProvider = {
  id: 'openai',
  label: 'OpenAI',
  kind: 'openai',
  protocol: 'openai-chat-completions',
  serverFlavor: 'openai',
  baseUrl: 'https://proxy.test/v1/',
  apiKey: 'sk-test',
  models: [],
  enabled: true,
};

const sse = (...events: unknown[]) =>
  new Response(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
  ).body!;

const completed = (output: unknown[], usage?: unknown) => ({
  type: 'response.completed',
  response: { status: 'completed', output, ...(usage ? { usage } : {}) },
});

describe('withOpenAiResponsesStream', () => {
  it('replays stored output and converts messages, tool results and tools', async () => {
    const history: OpenAiResponsesHistory = new WeakMap();
    const previous: ChatMessage = { role: 'assistant', content: 'Earlier' };
    const reasoning = { type: 'reasoning', encrypted_content: 'opaque' };
    history.set(previous, [reasoning]);
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(''));

    await withOpenAiResponsesStream(
      {
        provider,
        model: 'gpt-test',
        history,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Look' },
              { type: 'image_url', image_url: { url: 'data:image/png;x' } },
            ],
          },
          previous,
          { role: 'tool', tool_call_id: 'call-1', content: 'done' },
        ],
        tools: [
          {
            type: 'function',
            function: { name: 'tap', parameters: { type: 'object' } },
          },
        ],
      },
      {},
      async () => undefined,
    );

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://proxy.test/v1/responses');
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'gpt-test',
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Look' },
            {
              type: 'input_image',
              image_url: 'data:image/png;x',
              detail: 'auto',
            },
          ],
        },
        reasoning,
        { type: 'function_call_output', call_id: 'call-1', output: 'done' },
      ],
      stream: true,
      store: false,
      include: ['reasoning.encrypted_content'],
      tools: [
        {
          type: 'function',
          strict: false,
          name: 'tap',
          parameters: { type: 'object' },
        },
      ],
      parallel_tool_calls: false,
    });
  });
});

describe('consumeOpenAiResponsesStream', () => {
  it('streams text deltas and returns the completed message with tool calls and usage', async () => {
    const history: OpenAiResponsesHistory = new WeakMap();
    const deltas: string[] = [];
    const output = [
      { type: 'reasoning' },
      {
        type: 'message',
        content: [{ type: 'output_text', text: 'Hello' }],
      },
      {
        type: 'function_call',
        call_id: 'call-1',
        name: 'tap',
        arguments: '{"x":1}',
      },
    ];

    const result = await consumeOpenAiResponsesStream(
      sse(
        { type: 'response.output_text.delta', delta: 'Hel' },
        { type: 'response.output_text.delta', delta: 'lo' },
        completed(output, {
          input_tokens: 3,
          output_tokens: 2,
          total_tokens: 5,
        }),
      ),
      history,
      async (delta) => {
        deltas.push(delta);
      },
    );

    expect(deltas).toEqual(['Hel', 'lo']);
    expect(result).toMatchObject({
      content: 'Hello',
      reasoningPresent: true,
      finishReason: 'tool_calls',
      usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 },
      toolCalls: [
        {
          id: 'call-1',
          type: 'function',
          function: { name: 'tap', arguments: '{"x":1}' },
        },
      ],
    });
    expect(history.get(result.message)).toEqual(output);
  });

  it('finishes without tool calls as a stop', async () => {
    const result = await consumeOpenAiResponsesStream(
      sse(completed([])),
      new WeakMap(),
      async () => undefined,
    );
    expect(result).toMatchObject({
      content: '',
      finishReason: 'stop',
      message: { role: 'assistant', content: null, tool_calls: [] },
    });
    expect(result).not.toHaveProperty('usage');
  });

  it.each([
    [
      { type: 'response.incomplete' },
      'OpenAI returned an incomplete response.',
    ],
    [
      { type: 'response.failed', response: { error: { code: 'other' } } },
      'OpenAI reported a failure while streaming the response.',
    ],
    [
      { type: 'error', code: 'insufficient_quota' },
      'OpenAI rejected the model request (insufficient_quota).',
    ],
    [
      completed([{ type: 'function_call', name: 'tap' }]),
      'OpenAI returned an invalid function call.',
    ],
    [
      { type: 'response.completed', response: {} },
      'OpenAI returned an invalid response.',
    ],
  ])('rejects failure event %#', async (event, message) => {
    await expect(
      consumeOpenAiResponsesStream(sse(event), new WeakMap(), async () => {}),
    ).rejects.toThrow(message);
  });

  it('rejects a stream that ends before completion', async () => {
    await expect(
      consumeOpenAiResponsesStream(
        sse({ type: 'response.output_text.delta', delta: 'partial' }),
        new WeakMap(),
        async () => {},
      ),
    ).rejects.toThrow(
      'OpenAI ended the stream before completing the response.',
    );
  });
});

import { describe, it, expect, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import {
  consumeChatCompletionStream,
  providerStreamLimits,
  readProviderStreamFrames,
} from './ai-provider-stream';

const stream = (chunks: string[], cancel = vi.fn()) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks)
        controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel,
  });

const closedStream = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });

const decisionTool = 'submit_device_decision';

describe('provider stream limits', () => {
  it('preserves partial separators and UTF-8 characters across single-byte chunks', async () => {
    const bytes = new TextEncoder().encode('α\r\nsecond\n\r\nnext\r\n\nlast\r');
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    const frames: string[] = [];
    for await (const frame of readProviderStreamFrames(body, 'openai-sse'))
      frames.push(frame);
    expect(frames).toEqual(['α\r\nsecond', 'next', 'last\r']);
  });

  it('reads zero and partial metrics from a trailing usage-only frame', async () => {
    const event = {
      choices: [],
      usage: { prompt_tokens: 0, completion_tokens: '3', total_tokens: 3 },
      timings: { prompt_ms: 0, predicted_ms: 2.5, cache_n: null },
    };
    const result = await consumeChatCompletionStream({
      body: stream([`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`]),
    });
    expect(result.usage).toStrictEqual({ promptTokens: 0, totalTokens: 3 });
    expect(result.timings).toStrictEqual({ promptMs: 0, predictedMs: 2.5 });
  });

  it.each([-1, 0.5, providerStreamLimits.toolCalls, '0', null])(
    'rejects invalid tool index %s',
    async (index) => {
      const frame = JSON.stringify({
        choices: [{ delta: { tool_calls: [{ index, id: 'call' }] } }],
      });
      await expect(
        consumeChatCompletionStream({ body: stream([`data: ${frame}\n\n`]) }),
      ).rejects.toThrow('tool call index');
    },
  );

  it('bounds assistant content accumulated across valid frames', async () => {
    const frame =
      'data: ' +
      JSON.stringify({
        choices: [{ delta: { content: 'x'.repeat(1024 * 1024) } }],
      }) +
      '\n\n';
    await expect(
      consumeChatCompletionStream({ body: stream(Array(9).fill(frame)) }),
    ).rejects.toThrow('assistant content size');
  });

  it('bounds the total stream including ignored frames', async () => {
    const frame = ': ' + 'x'.repeat(1024 * 1024) + '\n\n';
    await expect(
      consumeChatCompletionStream({ body: stream(Array(32).fill(frame)) }),
    ).rejects.toThrow('stream body size');
  });
});

describe('chat completion streams', () => {
  it('normalizes Ollama native NDJSON thinking and tool calls', async () => {
    const onContentDelta = vi.fn();
    const result = await consumeChatCompletionStream({
      onContentDelta,
      format: 'ollama-ndjson',
      body: closedStream([
        '{"message":{"role":"assistant","thinking":"Inspect snapshot"},"done":false}\n',
        `{"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"${decisionTool}","arguments":{"kind":"finish","status":"blocked","finalText":"Blocked.","evidenceIds":[],"completedSubgoalIds":[]}}}]},"done":true,"done_reason":"stop","prompt_eval_count":40,"eval_count":10}\n`,
      ]),
    });

    expect(onContentDelta).not.toHaveBeenCalled();
    assert.equal(result.reasoningPresent, true);
    assert.equal(result.usage?.totalTokens, 50);
    assert.equal(result.toolCalls[0]?.id, 'ollama_call_0');
  });
});

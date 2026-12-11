import { strict as assert } from 'node:assert';
import { DEVICE_DECISION_TOOL_NAME } from './device-decision';
import { consumeChatCompletionStream } from '../../../ai-provider/ai-provider-stream';

describe('automation AI streaming', () => {
  it('consumes streamed assistant text', async () => {
    const deltas: string[] = [];
    const result = await consumeChatCompletionStream({
      body: streamFromText([
        'data: {"choices":[{"delta":{"content":"Open "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"settings"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
      onContentDelta: (delta) => {
        deltas.push(delta);
      },
    });

    assert.deepEqual(deltas, ['Open ', 'settings']);
    assert.equal(result.content, 'Open settings');
    assert.deepEqual(result.message, {
      role: 'assistant',
      content: 'Open settings',
      tool_calls: [],
    });
  });

  it('cancels the provider body when the SSE completion marker arrives before EOF', async () => {
    const cancel = jest.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
      },
      cancel,
    });

    await consumeChatCompletionStream({ body });

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(body.locked).toBe(false);
  });

  it('consumes streamed tool calls with chunked arguments', async () => {
    const result = await consumeChatCompletionStream({
      body: streamFromText([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"android__tap","arguments":"{\\"x\\":"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"10,\\"y\\":20}"}}]}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    });

    assert.deepEqual(result.toolCalls, [
      {
        id: 'call_1',
        type: 'function',
        function: {
          name: 'android__tap',
          arguments: '{"x":10,"y":20}',
        },
      },
    ]);
  });

  it('separates llama.cpp reasoning deltas from the public tool decision', async () => {
    const onContentDelta = jest.fn();
    const result = await consumeChatCompletionStream({
      onContentDelta,
      body: streamFromText([
        'data: {"choices":[{"delta":{"reasoning_content":"Need one grounded action."}}]}\n\n',
        `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"decision","type":"function","function":{"name":"${DEVICE_DECISION_TOOL_NAME}","arguments":"{\\"kind\\":\\"finish\\",\\"status\\":\\"blocked\\",\\"finalText\\":\\"No target.\\",\\"evidenceIds\\":[],\\"completedSubgoalIds\\":[]}"}}]}}]}\n\n`,
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":100,"completion_tokens":20,"total_tokens":120},"timings":{"prompt_ms":10,"predicted_ms":20,"cache_n":80}}\n\n',
        'data: [DONE]\n\n',
      ]),
    });

    expect(onContentDelta).not.toHaveBeenCalled();
    assert.equal(result.reasoningPresent, true);
    assert.equal(result.content, '');
    assert.equal(result.finishReason, 'tool_calls');
    assert.equal(result.usage?.totalTokens, 120);
    assert.equal(result.timings?.cacheTokens, 80);
    assert.equal(result.toolCalls[0]?.function.name, DEVICE_DECISION_TOOL_NAME);
  });

  it('normalizes Ollama native NDJSON thinking and tool calls', async () => {
    const onContentDelta = jest.fn();
    const result = await consumeChatCompletionStream({
      onContentDelta,
      format: 'ollama-ndjson',
      body: streamFromText([
        '{"message":{"role":"assistant","thinking":"Inspect snapshot"},"done":false}\n',
        `{"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"${DEVICE_DECISION_TOOL_NAME}","arguments":{"kind":"finish","status":"blocked","finalText":"Blocked.","evidenceIds":[],"completedSubgoalIds":[]}}}]},"done":true,"done_reason":"stop","prompt_eval_count":40,"eval_count":10}\n`,
      ]),
    });

    expect(onContentDelta).not.toHaveBeenCalled();
    assert.equal(result.reasoningPresent, true);
    assert.equal(result.usage?.totalTokens, 50);
    assert.equal(result.toolCalls[0]?.id, 'ollama_call_0');
  });
});

const streamFromText = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });

import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import {
  InvalidResponseBodyError,
  parseJsonBody,
  readBoundedJsonResponse,
} from './bounded-json-response';
import { ResponseBodyLimitError } from './bounded-response-body';

const streamedResponse = (chunks: string[], init?: ResponseInit) => {
  let pulled = 0;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[pulled++];
      if (chunk === undefined) controller.close();
      else controller.enqueue(new TextEncoder().encode(chunk));
    },
    cancel,
  });
  return { response: new Response(body, init), cancel, pulled: () => pulled };
};

describe('bounded JSON responses', () => {
  it('stops reading and cancels the body once the cap is exceeded', async () => {
    const { response, cancel, pulled } = streamedResponse([
      '"aaaaaaaa',
      'aaaaaaaa',
      'aaaaaaaa',
      'never read"',
    ]);
    await expect(
      readBoundedJsonResponse(response, { maxBytes: 12 }),
    ).rejects.toBeInstanceOf(ResponseBodyLimitError);
    expect(cancel).toHaveBeenCalled();
    expect(pulled()).toBeLessThan(4);
  });

  it('rejects a declared content length above the cap before reading', async () => {
    const { response, pulled } = streamedResponse(['{}'], {
      headers: { 'content-length': '4096' },
    });
    await expect(
      readBoundedJsonResponse(response, { maxBytes: 1024 }),
    ).rejects.toBeInstanceOf(ResponseBodyLimitError);
    expect(pulled()).toBe(0);
  });

  it('treats an empty body as undefined for the schema to judge', () => {
    expect(parseJsonBody('')).toBeUndefined();
    expect(parseJsonBody(' ', z.object({}).optional())).toBeUndefined();
    expect(() => parseJsonBody('', z.object({}))).toThrow(
      InvalidResponseBodyError,
    );
  });
});

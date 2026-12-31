import { describe, it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  InvalidResponseBodyError,
  parseJsonBody,
  readBoundedJsonResponse,
  readBoundedStreamText,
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
  const secret = 'upstream-secret-body';

  it('parses JSON within the byte cap and validates it with a schema', async () => {
    const { response } = streamedResponse(['{"count":', '2}']);
    await expect(
      readBoundedJsonResponse(response, {
        maxBytes: 16,
        schema: z.object({ count: z.number() }),
      }),
    ).resolves.toEqual({ count: 2 });
  });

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

  it('reports invalid JSON without echoing the body', async () => {
    const error = await readBoundedJsonResponse(new Response(`<${secret}>`))
      .then(() => null)
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(InvalidResponseBodyError);
    expect(error).toMatchObject({ reason: 'invalid_json' });
    expect((error as Error).message).not.toContain(secret);
  });

  it('reports a schema mismatch without echoing the body', async () => {
    const error = await readBoundedJsonResponse(
      Response.json({ count: secret }),
      { schema: z.object({ count: z.number() }) },
    )
      .then(() => null)
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(InvalidResponseBodyError);
    expect(error).toMatchObject({ reason: 'unexpected_shape' });
    expect((error as Error).message).not.toContain(secret);
  });

  it('treats an empty body as undefined for the schema to judge', () => {
    expect(parseJsonBody('')).toBeUndefined();
    expect(parseJsonBody(' ', z.object({}).optional())).toBeUndefined();
    expect(() => parseJsonBody('', z.object({}))).toThrow(
      InvalidResponseBodyError,
    );
  });
});

describe('bounded Node.js stream text', () => {
  it('decodes multibyte text split across chunks', async () => {
    const bytes = Buffer.from('"Żappka"');
    const stream = Readable.from([bytes.subarray(0, 2), bytes.subarray(2)]);
    await expect(readBoundedStreamText(stream, 64)).resolves.toBe('"Żappka"');
  });

  it('destroys the stream once the cap is exceeded', async () => {
    const stream = Readable.from(
      ['aaaa', 'bbbb', 'cccc'].map((chunk) => Buffer.from(chunk)),
    );
    await expect(readBoundedStreamText(stream, 6)).rejects.toBeInstanceOf(
      ResponseBodyLimitError,
    );
    expect(stream.destroyed).toBe(true);
  });

  it('rejects a declared content length above the cap', async () => {
    const stream = Object.assign(Readable.from([Buffer.from('{}')]), {
      headers: { 'content-length': '100' },
    });
    await expect(readBoundedStreamText(stream, 10)).rejects.toBeInstanceOf(
      ResponseBodyLimitError,
    );
    expect(stream.destroyed).toBe(true);
  });
});

import { it, expect, vi } from 'vitest';
import assert from 'node:assert/strict';
import {
  providerRequestHeaders,
  readProviderJson,
  withProviderResponse,
} from './ai-provider-http';

it('builds authenticated JSON provider headers', () => {
  assert.deepEqual(
    providerRequestHeaders({ apiKey: 'secret' }, { json: true }),
    {
      authorization: 'Bearer secret',
      'content-type': 'application/json',
    },
  );
});

it('skips requests canceled or expired before dispatch', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    const abortSignal = AbortSignal.abort();
    await expect(
      withProviderResponse(
        'http://provider.test',
        {},
        { abortSignal },
        readProviderJson,
      ),
    ).rejects.toMatchObject({ kind: 'canceled' });
    await expect(
      withProviderResponse(
        'http://provider.test',
        {},
        { timeoutMs: 0 },
        readProviderJson,
      ),
    ).rejects.toMatchObject({ kind: 'timeout' });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('enforces the timeout while reading a response body', async () => {
  vi.useFakeTimers();
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener(
            'abort',
            () => controller.error(init.signal?.reason),
            { once: true },
          );
        },
      });
      return new Response(body);
    });
  try {
    const pending = withProviderResponse(
      'http://provider.test',
      {},
      { timeoutMs: 25 },
      readProviderJson,
    );
    const expected = expect(pending).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(25);
    await expected;
  } finally {
    fetch.mockRestore();
    vi.useRealTimers();
  }
});

it.each(['timeout', 'canceled'] as const)(
  'retains the first abort cause when body cleanup is delayed (%s)',
  async (first) => {
    vi.useFakeTimers();
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response());
    const parent = new AbortController();
    let finish!: () => void;
    const body = new Promise<void>((resolve) => {
      finish = resolve;
    });
    try {
      const pending = withProviderResponse(
        'http://provider.test',
        {},
        { abortSignal: parent.signal, timeoutMs: 25 },
        () => body,
      );
      if (first === 'canceled') parent.abort();
      await vi.advanceTimersByTimeAsync(25);
      parent.abort();
      finish();
      await expect(pending).rejects.toMatchObject({ kind: first });
    } finally {
      fetch.mockRestore();
      vi.useRealTimers();
    }
  },
);

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import type { ActRequest } from '@rebroid/core/automation/management/act-contract';
import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ActOptions } from './management-gateway';
import { WebManagementGateway } from './web-management-gateway';

const request: ActRequest = {
  ownerUserId: 'owner',
  origin: { trigger: 'manual' },
  run: { id: 'run', workflowId: 'w', workflowName: 'Nightly', stepId: 'make' },
  uses: 'rebroid.vm.createFromTemplate',
  with: { template: { id: 'template' } },
};
const lineOf = (line: object) => `${JSON.stringify(line)}\n`;
const done = { state: 'done', outputs: { name: 'web' }, text: 'Created.' };

describe('asking web for a management step', () => {
  let server: Server;
  let answer: (response: ServerResponse, request: IncomingMessage) => void;
  let gateway: WebManagementGateway;

  beforeEach(async () => {
    server = createServer((incoming, response) => answer(response, incoming));
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const { port } = server.address() as AddressInfo;
    gateway = new WebManagementGateway(
      new ConfigService({
        app: {
          webInternalUrl: `http://127.0.0.1:${port}`,
          sharedSecret: 'test-key',
        },
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    server.closeAllConnections();
    server.close();
  });

  const act = (options: Partial<ActOptions> = {}) =>
    gateway.act(request, {
      reads: false,
      signal: new AbortController().signal,
      onProgress: () => undefined,
      ...options,
    });

  it('reads the answer line by line, however the network cuts it', async () => {
    const received: { url?: string; secret?: unknown; body?: unknown } = {};
    answer = (response, incoming) => {
      void (async () => {
        let body = '';
        for await (const chunk of incoming) body += String(chunk);
        received.url = incoming.url;
        received.secret = incoming.headers[orchestratorSecretHeader];
        received.body = JSON.parse(body);
        const bytes = Buffer.from(
          lineOf({ state: 'working', progress: 40, note: 'Kopiuję…' }) +
            lineOf({ state: 'working' }) +
            JSON.stringify(done),
        );
        // In the middle of a letter of two bytes.
        const cut = bytes.indexOf(Buffer.from('ę')) + 1;
        response.write(bytes.subarray(0, cut));
        setTimeout(() => response.end(bytes.subarray(cut)), 20);
      })();
    };
    const onProgress = vi.fn();
    await expect(act({ onProgress })).resolves.toEqual(done);
    expect(onProgress.mock.calls).toEqual([
      [{ progress: 40, note: 'Kopiuję…' }],
      [{}],
    ]);
    expect(received).toEqual({
      url: '/api/internal/automations/act',
      secret: 'test-key',
      body: request,
    });
  });

  const status = (code: number, body: string) => () => {
    answer = (response) => response.writeHead(code).end(body);
  };
  const failed = (certain: boolean) =>
    lineOf({
      state: 'failed',
      certain,
      message: 'The pool is full.',
      outputs: { name: 'web' },
    });
  const working = lineOf({ state: 'working' });

  it.each<[string, 'failed' | 'uncertain', string, () => void]>([
    [
      'web says that nothing happened',
      'failed',
      'The pool is full.',
      status(200, working + failed(true)),
    ],
    [
      'web does not know what happened',
      'uncertain',
      'The pool is full.',
      status(200, working + failed(false)),
    ],
    [
      'web refuses the request with a reason',
      'failed',
      'The pool is full.',
      status(403, failed(true)),
    ],
    [
      'web refuses the request without one',
      'failed',
      'refused this step with status 400',
      status(400, '<html>'),
    ],
    ['web breaks', 'uncertain', 'may have been done', status(502, 'Bad')],
    [
      'the answer has no last line',
      'uncertain',
      'may have been done',
      status(200, working),
    ],
    [
      'the answer is no JSON',
      'uncertain',
      'may have been done',
      status(200, `${working}oops\n`),
    ],
    [
      'the connection is lost on the way',
      'uncertain',
      'may have been done',
      () => {
        answer = (response) => {
          response.write(working);
          setTimeout(() => response.destroy(), 20);
        };
      },
    ],
  ])('fails when %s', async (_, outcome, message, arrange) => {
    arrange();
    await expect(act()).rejects.toMatchObject({
      outcome,
      message: expect.stringContaining(message) as string,
    });
  });

  it('knows that nothing was done when web does not listen', async () => {
    server.close();
    await expect(act()).rejects.toMatchObject({
      outcome: 'failed',
      message: expect.stringContaining('Nothing was done') as string,
    });
  });

  it('leaves no doubt about a step that only reads', async () => {
    status(200, working)();
    await expect(act({ reads: true })).rejects.toMatchObject({
      outcome: 'failed',
    });
  });

  it('gives up once web is silent, and not while it works', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let send: ServerResponse | undefined;
    answer = (response) => {
      response.write(working);
      send = response;
    };
    const onProgress = vi.fn();
    const settled = vi.fn();
    const acted = act({ onProgress }).catch(settled);
    for (const heard of [1, 2, 3]) {
      await vi.waitFor(() => expect(onProgress).toHaveBeenCalledTimes(heard));
      vi.advanceTimersByTime(59_000);
      send?.write(working);
    }
    await vi.waitFor(() => expect(onProgress).toHaveBeenCalledTimes(4));
    expect(settled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    await acted;
    expect(settled.mock.calls[0][0]).toMatchObject({ outcome: 'uncertain' });
  });
});

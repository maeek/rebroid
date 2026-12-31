import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import websocket from '@fastify/websocket';
import { Logger } from '@nestjs/common';
import Fastify, { type FastifyInstance } from 'fastify';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buffer, text } from 'node:stream/consumers';
import { WebSocket } from 'ws';
import { streamTicketRefused, uploadTooLarge } from './workspace-stream-errors';
import { registerWorkspaceStreamRoutes } from './workspace-stream-routes';
import type { StreamUpload } from './workspace-stream-uploads';

const ticket = 'T'.repeat(43);
const id = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01';
const base = `/container-workspaces/streams/${id}`;
const token = `selkies.token.${Buffer.from(ticket).toString('base64url')}`;
const origin = 'null';
/** What a browser that is signed in to Rebroid on the same host may attach. */
const cookie = 'next-auth.session-token=abc';

const until = async (isDone: () => boolean) => {
  while (!isDone()) await new Promise((resolve) => setTimeout(resolve, 5));
};

let fastify: FastifyInstance;
let port: number;
const streams = {
  serve: vi.fn(),
  onEnd: vi.fn(),
  upload: vi.fn(),
};

beforeAll(() => Logger.overrideLogger(false));

beforeEach(async () => {
  streams.serve
    .mockReset()
    .mockImplementation(async (socket: WebSocket) =>
      socket.close(4001, 'Invalid Token'),
    );
  streams.onEnd.mockReset().mockReturnValue(null);
  streams.upload.mockReset().mockResolvedValue(undefined);
  fastify = Fastify();
  await fastify.register(websocket);
  await registerWorkspaceStreamRoutes(fastify, streams);
  await fastify.listen({ port: 0, host: '127.0.0.1' });
  port = (fastify.server.address() as AddressInfo).port;
});

afterEach(() => fastify.close());

describe('the socket', () => {
  const connect = async (
    protocols: string[],
    headers: Record<string, string> = {},
  ) => {
    const socket = new WebSocket(
      `ws://127.0.0.1:${port}${base}/socket`,
      protocols,
      { origin, headers },
    );
    const [code, reason] = (await once(socket, 'close')) as [number, Buffer];
    return { code, reason: reason.toString(), protocol: socket.protocol };
  };
  const seen = () => streams.serve.mock.calls.map((call) => call.slice(1));

  it.each([[['selkies', token]], [[token, 'selkies']]])(
    'takes the ticket from the protocols and answers with selkies: %j',
    async (protocols) => {
      const { code, reason, protocol } = await connect(protocols);
      expect({ code, reason }).toEqual({ code: 4001, reason: 'Invalid Token' });
      expect(protocol).toBe('selkies');
      expect(seen()).toEqual([[{ ticket, workspaceId: id }, origin]]);
    },
  );

  it.each([
    ['none', ['selkies']],
    ['one that is not encoded', ['selkies', `selkies.token.${ticket}`]],
    ['one that is too long', ['selkies', `${token}${'x'.repeat(60)}`]],
  ])('knows no ticket from %s', async (_what, protocols) => {
    await connect(protocols);
    expect(seen()).toEqual([[{ ticket: null, workspaceId: id }, origin]]);
  });

  it('does the same with a cookie', async () => {
    await connect(['selkies', token], { cookie });
    await connect(['selkies'], { cookie });
    expect(seen()).toEqual([
      [{ ticket, workspaceId: id }, origin],
      [{ ticket: null, workspaceId: id }, origin],
    ]);
  });

  it('is not there for a plain request', async () => {
    const response = await fastify.inject({ url: `${base}/socket` });
    expect(response.statusCode).toBe(404);
    expect(streams.serve).not.toHaveBeenCalled();
  });
});

describe('the session', () => {
  const headers = { authorization: `Bearer ${ticket}` };

  it('answers at once and says why the stream ended in its last line', async () => {
    const stop = vi.fn();
    streams.onEnd.mockReturnValue(stop);
    const response = await fetch(`http://127.0.0.1:${port}${base}/session`, {
      headers,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(streams.onEnd.mock.calls[0][0]).toEqual({ ticket, workspaceId: id });

    const [, end] = streams.onEnd.mock.calls[0] as [
      unknown,
      (reason: string) => void,
    ];
    end('machine_stopped');
    expect((await response.text()).split('\n').at(-1)).toBe('machine_stopped');
  });

  it('stops listening when the browser leaves', async () => {
    const left = new Promise<void>((resolve) =>
      streams.onEnd.mockReturnValue(resolve),
    );
    const leaving = new AbortController();
    await fetch(`http://127.0.0.1:${port}${base}/session`, {
      headers,
      signal: leaving.signal,
    });
    leaving.abort();
    await left;
  });

  it.each([
    ['no ticket', {}],
    ['a cookie instead', { cookie }],
    ['another scheme', { authorization: `Basic ${ticket}` }],
    ['half a ticket', { authorization: 'Bearer abc' }],
  ])('is refused with %s', async (_what, headers) => {
    const response = await fastify.inject({
      url: `${base}/session`,
      headers: headers as Record<string, string>,
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'unauthenticated' });
    expect(streams.onEnd.mock.calls[0][0]).toEqual({
      ticket: null,
      workspaceId: id,
    });
  });
});

describe('an upload', () => {
  const post = (
    payload: string | Buffer,
    headers: Record<string, string> = {},
  ) =>
    fastify.inject({
      method: 'POST',
      url: `${base}/upload`,
      headers: {
        authorization: `Bearer ${ticket}`,
        'x-upload-path': 'report.txt',
        ...headers,
      },
      payload,
    });

  it.each([
    'application/octet-stream',
    'application/json',
    'text/plain',
    'image/png',
  ])('streams a body of type %s as it is', async (type) => {
    let received = '';
    streams.upload.mockImplementation(
      async (_request, upload: StreamUpload) => {
        received = await text(upload.body);
      },
    );
    const response = await post('{not json', { 'content-type': type });
    expect(response.statusCode).toBe(204);
    expect(received).toBe('{not json');
    expect(streams.upload.mock.calls[0]).toEqual([
      { ticket, workspaceId: id },
      expect.objectContaining({ path: 'report.txt', bytes: 9 }),
    ]);
  });

  it('answers why it was refused, and nothing of an unexpected failure', async () => {
    streams.upload.mockRejectedValueOnce(streamTicketRefused());
    expect((await post('x', { cookie })).statusCode).toBe(401);
    streams.upload.mockRejectedValueOnce(uploadTooLarge());
    expect((await post('x')).json()).toMatchObject({
      code: 'payload_too_large',
    });
    streams.upload.mockRejectedValueOnce(new Error('/secret/path'));
    const failed = await post('x');
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain('secret');
  });

  it('takes no slice of a larger file, which would be stored as the whole one', async () => {
    const response = await post('x', {
      'x-upload-id': 'a',
      'x-upload-offset': '0',
    });
    expect(response.statusCode).toBe(413);
    expect(streams.upload).not.toHaveBeenCalled();
  });

  it('reads the rest of a refused body, so that the answer arrives', async () => {
    streams.upload.mockRejectedValue(streamTicketRefused());
    const response = await fetch(`http://127.0.0.1:${port}${base}/upload`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ticket}` },
      body: Buffer.alloc(4 * 1024 ** 2),
    });
    expect(response.status).toBe(401);
  });

  it('is broken off when the browser leaves', async () => {
    const aborted = new Promise<void>((resolve) =>
      streams.upload.mockImplementation(
        async (_request, { signal, body }: StreamUpload) => {
          signal.addEventListener('abort', () => resolve());
          await buffer(body);
        },
      ),
    );
    const request = httpRequest({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: `${base}/upload`,
      headers: { authorization: `Bearer ${ticket}` },
    });
    request.on('error', () => undefined);
    request.write('half a file');
    await until(() => streams.upload.mock.calls.length > 0);
    request.destroy();
    await aborted;
  });
});

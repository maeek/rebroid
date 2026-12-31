import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { shortenTimers } from '../../../../test/shorten-timers';
import { ConfigService } from '@nestjs/config';
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { askWebInternal, requestWebInternal } from './ask-web-internal';
import { browserCredentials } from './browser-credentials';

describe('browserCredentials', () => {
  const host = 'rebroid.example.com';
  const cookie = 'next-auth.session-token=abc';

  it('keeps only session cookies for a same-origin request', () => {
    expect(
      browserCredentials({
        host,
        origin: `https://${host}`,
        cookie: `theme=dark; ${cookie}`,
      }),
    ).toEqual({ host, cookie });
  });

  it('refuses a cross-origin request', () => {
    expect(
      browserCredentials({ host, origin: 'https://evil.example', cookie }),
    ).toBeNull();
  });

  it('refuses a request without a session or a readable host', () => {
    const origin = `https://${host}`;
    expect(
      browserCredentials({ host, origin, cookie: 'theme=dark' }),
    ).toBeNull();
    expect(browserCredentials({ host: 'a/b', origin, cookie })).toBeNull();
  });

  it('lets only a download leave out its origin, never send a wrong one', () => {
    const download = { requireOrigin: false };
    expect(browserCredentials({ host, cookie })).toBeNull();
    expect(browserCredentials({ host, cookie }, download)).toEqual({
      host,
      cookie,
    });
    expect(
      browserCredentials(
        { host, cookie, origin: 'https://evil.example' },
        download,
      ),
    ).toBeNull();
  });

  describe("behind Next's development proxy", () => {
    const previousMode = process.env.NODE_ENV;
    const proxied = (origin: string) => ({
      host: 'localhost:4100',
      'x-forwarded-host': '127.0.0.1:3000',
      origin,
      cookie,
    });

    afterEach(() => {
      process.env.NODE_ENV = previousMode;
    });

    it('takes the forwarded host in development', () => {
      process.env.NODE_ENV = 'development';
      expect(browserCredentials(proxied('https://127.0.0.1:3000'))).toEqual({
        host: '127.0.0.1:3000',
        cookie,
      });
      expect(browserCredentials(proxied('https://evil.example'))).toBeNull();
      expect(
        browserCredentials({ host, origin: `https://${host}`, cookie }),
      ).toEqual({ host, cookie });
    });

    it.each(['production', 'test'])('ignores it in %s', (mode) => {
      process.env.NODE_ENV = mode;
      expect(browserCredentials(proxied('https://127.0.0.1:3000'))).toBeNull();
      expect(browserCredentials(proxied('https://localhost:4100'))).toEqual({
        host: 'localhost:4100',
        cookie,
      });
    });
  });
});

describe('askWebInternal', () => {
  const credentials = { host: 'rebroid.example.com', cookie: 'a=b' };
  let server: Server;
  let respond: (response: ServerResponse) => void;
  let requests: Array<{ url?: string; headers: IncomingHttpHeaders }>;
  let config: ConfigService;

  beforeEach(async () => {
    requests = [];
    respond = (response) => response.writeHead(204).end();
    server = createServer((request, response) => {
      requests.push({ url: request.url, headers: request.headers });
      respond(response);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;
    config = new ConfigService({
      app: {
        sharedSecret: 'shared-secret',
        webInternalUrl: `http://127.0.0.1:${port}`,
      },
    });
  });

  afterEach(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );

  it('sends the cookie, public host and service secret and returns the body', async () => {
    respond = (response) =>
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end('{"ok":1}');
    await expect(
      askWebInternal(config, '/api/internal/x', credentials),
    ).resolves.toEqual({ ok: 1 });
    expect(requests).toEqual([
      {
        url: '/api/internal/x',
        headers: expect.objectContaining({
          cookie: 'a=b',
          'x-forwarded-host': credentials.host,
          'x-forwarded-proto': 'https',
          'x-orchestrator-secret': 'shared-secret',
        }),
      },
    ]);
  });

  it('sends the extra headers it is given, and never lets them replace the credentials', async () => {
    respond = (response) =>
      response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    await askWebInternal(config, '/api/internal/x', credentials, {
      extraHeaders: {
        'x-subject': 'a',
        cookie: 'stolen=1',
        'x-orchestrator-secret': 'other',
      },
    });
    expect(requests[0].headers).toMatchObject({
      'x-subject': 'a',
      cookie: 'a=b',
      'x-orchestrator-secret': 'shared-secret',
    });
  });

  it.each([
    ['a refusal', (r: ServerResponse) => r.writeHead(403).end()],
    [
      'a redirect',
      (r: ServerResponse) => r.writeHead(302, { location: '/l' }).end(),
    ],
    ['a non-JSON body', (r: ServerResponse) => r.writeHead(200).end('ok')],
  ])('answers null for %s, which is a refusal', async (_label, handler) => {
    respond = handler;
    await expect(
      askWebInternal(config, '/api/internal/x', credentials),
    ).resolves.toBeNull();
    await expect(
      requestWebInternal(config, '/api/internal/x', credentials),
    ).resolves.toEqual({ state: 'refused' });
    // A redirect is not followed.
    expect(requests).toHaveLength(2);
  });

  it.each([
    ['a server error', (r: ServerResponse) => r.writeHead(502).end()],
    ['a dropped connection', (r: ServerResponse) => r.destroy()],
    [
      'an answer that breaks off',
      (r: ServerResponse) => {
        r.writeHead(200, { 'content-length': '10' });
        r.write('{');
        setImmediate(() => r.destroy());
      },
    ],
  ])('answers null for %s, which is unreachable', async (_label, handler) => {
    respond = handler;
    await expect(
      askWebInternal(config, '/api/internal/x', credentials),
    ).resolves.toBeNull();
    await expect(
      requestWebInternal(config, '/api/internal/x', credentials),
    ).resolves.toEqual({ state: 'unreachable' });
  });

  it('answers null when the caller aborts', async () => {
    respond = (r) => r.writeHead(200).end('{}');
    await expect(
      askWebInternal(config, '/x', credentials, {
        signal: AbortSignal.abort(),
      }),
    ).resolves.toBeNull();
  });

  it('gives up on a web app that never answers', async () => {
    shortenTimers(2_000, 50);
    respond = () => undefined;
    await expect(askWebInternal(config, '/x', credentials)).resolves.toBeNull();
  });
});

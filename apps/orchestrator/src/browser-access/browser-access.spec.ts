import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { askWebInternal } from './ask-web-internal';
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

  it('answers null when the caller aborts', async () => {
    respond = (r) => r.writeHead(200).end('{}');
    await expect(
      askWebInternal(config, '/x', credentials, {
        signal: AbortSignal.abort(),
      }),
    ).resolves.toBeNull();
  });
});

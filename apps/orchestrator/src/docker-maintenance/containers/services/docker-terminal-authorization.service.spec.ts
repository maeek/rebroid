import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DockerTerminalAuthorizationService,
  terminalBrowserCredentials,
} from './docker-terminal-authorization.service';

describe('terminalBrowserCredentials', () => {
  const host = 'rebroid.example.com';
  const origin = `https://${host}`;
  const session = 'next-auth.session-token=abc';

  it('forwards only the session cookies for a same-origin request', () => {
    expect(
      terminalBrowserCredentials({
        host,
        origin,
        cookie: `theme=dark; ${session};csrf=1; next-auth.csrf-token=x; next-auth.callback-url=y`,
      }),
    ).toEqual({ host, cookie: session });
    expect(
      terminalBrowserCredentials({
        host,
        origin,
        cookie:
          '__Secure-next-auth.session-token.0=a; other=1; __Secure-next-auth.session-token.1=b',
      }),
    ).toEqual({
      host,
      cookie:
        '__Secure-next-auth.session-token.0=a; __Secure-next-auth.session-token.1=b',
    });
  });

  it.each([
    ['no session cookie', 'theme=dark; next-auth.csrf-token=x'],
    ['a look-alike cookie name', 'xnext-auth.session-token=a'],
    ['a different prefix', '__Host-next-auth.session-token=a'],
    ['a suffixed cookie name', 'next-auth.session-token-old=a'],
    ['a non-numeric chunk', 'next-auth.session-token.a=a'],
    ['an empty header', ''],
  ])('rejects %s', (_label, cookie) => {
    expect(terminalBrowserCredentials({ host, origin, cookie })).toBeNull();
  });

  it.each<[string, IncomingHttpHeaders]>([
    ['a missing host', { origin, cookie: session }],
    ['a missing origin', { host, cookie: session }],
    ['a missing cookie', { host, origin }],
    ['an opaque origin', { host, origin: 'null', cookie: session }],
    [
      'a cross-site origin',
      { host, origin: 'https://evil.example', cookie: session },
    ],
    [
      'a parent-domain origin',
      { host, origin: 'https://example.com', cookie: session },
    ],
    [
      'a plain-HTTP origin',
      { host, origin: `http://${host}`, cookie: session },
    ],
    ['a different port', { host, origin: `${origin}:8443`, cookie: session }],
    ['an origin with a path', { host, origin: `${origin}/`, cookie: session }],
    ['a host with a path', { host: `${host}/x`, origin, cookie: session }],
    [
      'a host with credentials',
      { host: `user@${host}`, origin, cookie: session },
    ],
    ['a host with whitespace', { host: `${host} `, origin, cookie: session }],
    ['an unparsable host', { host: '[', origin: 'https://[', cookie: session }],
  ])('rejects %s', (_label, headers) => {
    expect(terminalBrowserCredentials(headers)).toBeNull();
  });

  it('accepts a matching non-default port and normalizes the default port', () => {
    expect(
      terminalBrowserCredentials({
        host: `${host}:8443`,
        origin: `${origin}:8443`,
        cookie: session,
      }),
    ).toEqual({ host: `${host}:8443`, cookie: session });
    expect(
      terminalBrowserCredentials({
        host: `${host}:443`,
        origin,
        cookie: session,
      }),
    ).toEqual({ host: `${host}:443`, cookie: session });
  });
});

describe('DockerTerminalAuthorizationService', () => {
  const credentials = {
    host: 'rebroid.example.com',
    cookie: 'next-auth.session-token=abc',
  };
  const identity = {
    userId: 'user-1',
    accountSessionId: '4d6b9a4e-6c1f-4f55-9a3f-0b0c2f6c5a10',
  };
  let server: Server;
  let respond: (response: ServerResponse) => void;
  let requests: Array<{ url?: string; headers: IncomingHttpHeaders }>;
  let service: DockerTerminalAuthorizationService;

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
    service = new DockerTerminalAuthorizationService(
      new ConfigService({
        app: {
          sharedSecret: 'shared-secret',
          webInternalUrl: `http://127.0.0.1:${port}`,
        },
      }),
    );
  });

  afterEach(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );

  const json = (status: number, body: unknown) => (response: ServerResponse) =>
    response
      .writeHead(status, { 'content-type': 'application/json' })
      .end(JSON.stringify(body));

  it('asks the web app to authorize only the filtered session for the public host', async () => {
    respond = json(200, identity);

    await expect(service.authorize(credentials)).resolves.toEqual({
      state: 'granted',
      identity,
    });
    expect(requests).toEqual([
      {
        url: '/api/internal/docker-terminal/authorize',
        headers: expect.objectContaining({
          cookie: credentials.cookie,
          'x-forwarded-host': credentials.host,
          'x-forwarded-proto': 'https',
          'x-orchestrator-secret': 'shared-secret',
        }),
      },
    ]);
  });

  it('names the container only while a terminal opens', async () => {
    respond = json(200, identity);
    const containerId = 'c'.repeat(64);
    await service.authorize(credentials, undefined, containerId);
    await service.authorize(credentials);
    expect(
      requests.map(
        ({ headers }) => headers['x-rebroid-docker-terminal-container'],
      ),
    ).toEqual([containerId, undefined]);
  });

  it.each([
    ['a refusal', json(401, identity)],
    [
      'a redirect',
      (response: ServerResponse) =>
        response.writeHead(302, { location: '/login' }).end(),
    ],
    ['an invalid identity', json(200, { ...identity, accountSessionId: 'x' })],
    [
      'a missing user',
      json(200, { accountSessionId: identity.accountSessionId }),
    ],
    [
      'a non-JSON body',
      (response: ServerResponse) => response.writeHead(200).end('ok'),
    ],
  ])('refuses on %s', async (_label, handler) => {
    respond = handler;
    await expect(service.authorize(credentials)).resolves.toEqual({
      state: 'refused',
    });
    expect(requests).toHaveLength(1);
  });

  it('tells no answer from a refusal', async () => {
    const unreachable = { state: 'unreachable' };
    respond = json(200, identity);
    await expect(
      service.authorize(credentials, AbortSignal.abort()),
    ).resolves.toEqual(unreachable);

    respond = json(500, identity);
    await expect(service.authorize(credentials)).resolves.toEqual(unreachable);

    await new Promise<void>((resolve) => server.close(() => resolve()));
    await expect(service.authorize(credentials)).resolves.toEqual(unreachable);
  });
});

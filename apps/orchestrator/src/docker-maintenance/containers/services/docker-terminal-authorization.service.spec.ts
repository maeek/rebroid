import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { DockerTerminalAuthorizationService } from './docker-terminal-authorization.service';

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

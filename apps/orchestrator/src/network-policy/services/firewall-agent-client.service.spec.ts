import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  FirewallAgentClientService,
  FirewallAgentStaleError,
} from './firewall-agent-client.service';

describe('FirewallAgentClientService responses', () => {
  let server: Server;
  let reply: (response: ServerResponse) => void;
  let endpoint: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      request.resume();
      request.on('end', () => reply(response));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const client = () =>
    new FirewallAgentClientService(
      { getOrThrow: () => 'test-firewall-secret' } as never,
      {
        readFirewallServiceSettings: async () => ({
          endpoint,
          timeoutMs: 2_000,
        }),
      } as never,
      { isEnabled: () => true } as never,
    );
  const policy = {
    containerId: 'container-1',
    containerIp: '172.30.0.2',
    enabled: true,
    allowCidrs: [],
    generation: 2,
  };
  const json =
    (status: number, body: unknown) => (response: ServerResponse) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };

  it('returns an acknowledged policy', async () => {
    reply = json(200, {
      status: 'applied',
      message: 'Firewall policy applied.',
    });
    await expect(client().apply('app-1', policy)).resolves.toEqual({
      status: 'applied',
      message: 'Firewall policy applied.',
    });
  });

  it.each([
    [
      'apply',
      (agent: FirewallAgentClientService) => agent.apply('app-1', policy),
    ],
    [
      'refresh',
      (agent: FirewallAgentClientService) => agent.refresh('app-1', policy),
    ],
    [
      'reconcile',
      (agent: FirewallAgentClientService) => agent.reconcile([], 1),
    ],
  ])('maps a 409 from %s to a stale error', async (_name, send) => {
    reply = json(409, {
      message: 'Stale policy revision, generation, or runtime.',
    });
    const error = await send(client()).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(FirewallAgentStaleError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ code: 'firewall_agent_stale' });
  });

  it('keeps the agent message for other failures', async () => {
    reply = json(503, { message: 'Firewall backend is unavailable.' });
    const error = await client()
      .apply('app-1', policy)
      .catch((reason: unknown) => reason);
    expect(error).not.toBeInstanceOf(FirewallAgentStaleError);
    expect(error).toMatchObject({
      message: 'Firewall backend is unavailable.',
    });
  });

  it('rejects an oversized response without buffering it', async () => {
    reply = (response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(`{"message":"${'x'.repeat(128 * 1024)}"}`);
    };
    await expect(client().apply('app-1', policy)).rejects.toThrow(
      'Firewall agent response is too large.',
    );
  });

  it('rejects invalid JSON without echoing it', async () => {
    reply = (response) => {
      response.writeHead(500);
      response.end('<upstream-secret-body>');
    };
    const error = await client()
      .apply('app-1', policy)
      .catch((reason: unknown) => reason);
    expect(error).toMatchObject({
      message: 'Firewall agent returned invalid JSON.',
    });
  });

  it('rejects a response with an unexpected shape', async () => {
    reply = json(200, { status: 7 });
    await expect(client().apply('app-1', policy)).rejects.toThrow(
      'Firewall agent returned an unexpected response.',
    );
  });
});

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { OwnerOpenDeviceLimitService } from './owner-open-device-limit.service';

describe('OwnerOpenDeviceLimitService', () => {
  let server: Server;
  let reply: (response: {
    status: number;
    headers?: Record<string, string>;
  }) => void;
  let received: IncomingMessage[];
  let service: OwnerOpenDeviceLimitService;

  beforeEach(async () => {
    received = [];
    let next = { status: 204, headers: {} as Record<string, string> };
    reply = (response) => {
      next = { headers: {}, ...response };
    };
    server = createServer((request, response) => {
      received.push(request);
      response.writeHead(next.status, next.headers);
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    service = new OwnerOpenDeviceLimitService(
      new ConfigService({
        app: {
          webInternalUrl: `http://127.0.0.1:${port}`,
          sharedSecret: 'secret',
        },
      }),
    );
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("asks web for the owner's limit with the shared secret", async () => {
    reply({ status: 204, headers: { 'x-rebroid-max-open-apps': '3' } });

    await expect(service.openDeviceLimit('user-1')).resolves.toBe(3);
    expect(received[0].url).toBe(
      '/api/internal/owners/open-device-limit?ownerUserId=user-1',
    );
    expect(received[0].headers['x-orchestrator-secret']).toBe('secret');
  });

  it('has no limit for an unlimited owner or a device without an owner', async () => {
    reply({ status: 204, headers: { 'x-rebroid-max-open-apps': 'unlimited' } });

    await expect(service.openDeviceLimit('user-1')).resolves.toBeUndefined();
    await expect(service.openDeviceLimit(null)).resolves.toBeUndefined();
    expect(received).toHaveLength(1);
  });

  it('fails when web does not answer with a valid limit', async () => {
    reply({ status: 503 });
    await expect(service.openDeviceLimit('user-1')).rejects.toThrow(
      "The owner's open-device limit could not be checked.",
    );
    reply({ status: 204, headers: { 'x-rebroid-max-open-apps': 'many' } });
    await expect(service.openDeviceLimit('user-1')).rejects.toThrow(
      "The owner's open-device limit could not be checked.",
    );
    reply({ status: 404 });
    await expect(service.openDeviceLimit('gone')).rejects.toThrow(
      'The owner of this device no longer exists.',
    );
  });
});

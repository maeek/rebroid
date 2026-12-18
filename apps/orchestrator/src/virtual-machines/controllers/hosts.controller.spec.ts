import { ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { LibvirtAdapterError } from '../../libvirt/contracts/libvirt-error';
import type { HostSummary } from '../../libvirt/contracts/libvirt-host';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import { LIBVIRT_INVENTORY } from '../../libvirt/contracts/libvirt-inventory.port';
import { HostsController } from './hosts.controller';

const since = new Date('2026-12-16T10:00:00.000Z');
const fingerprint = `SHA256:${'B'.repeat(43)}`;
const host: HostSummary = {
  id: 'host-1',
  name: 'KVM 1',
  kind: 'ssh',
  state: {
    state: 'unreachable',
    since,
    reason: {
      code: 'connection-refused',
      message: 'The host refused the connection.',
    },
  },
  remote: {
    address: 'kvm1.example.com',
    port: 22,
    username: 'root',
    enabled: true,
    poolSize: 3,
    pinnedFingerprint: fingerprint,
    presentedFingerprint: null,
    keyAuthorized: false,
  },
};
const key = {
  publicKey: 'ssh-ed25519 AAAA',
  authorizedKey:
    'restrict,port-forwarding,command="virt-ssh-helper qemu:///system" ssh-ed25519 AAAA rebroid-KVM-1',
  suggestedSshdConfig:
    'Match User root\n  AllowTcpForwarding local\n  AllowStreamLocalForwarding local\n  PermitListen none\n  X11Forwarding no\n  PermitTTY no\n',
  pending: false,
};

describe('HostsController', () => {
  let server: NestFastifyApplication;
  const hosts = {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    acceptHostKey: jest.fn(),
    reconnect: jest.fn(),
    getPublicKey: jest.fn(),
    rekey: jest.fn(),
  };

  const inventory = { readHostResources: jest.fn() };

  beforeEach(async () => {
    for (const method of Object.values(hosts)) method.mockReset();
    inventory.readHostResources.mockReset();
    const module = await Test.createTestingModule({
      controllers: [HostsController],
      providers: [
        { provide: LIBVIRT_HOSTS, useValue: hosts },
        { provide: LIBVIRT_INVENTORY, useValue: inventory },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => server.close());

  it('lists hosts with ISO dates and the safe reason', async () => {
    hosts.list.mockReturnValue([host]);

    const response = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      {
        ...host,
        state: {
          state: 'unreachable',
          since: since.toISOString(),
          reason: host.state.state === 'unreachable' ? host.state.reason : null,
        },
      },
    ]);
  });

  it('reads the live resources of a host', async () => {
    inventory.readHostResources.mockResolvedValue({
      collectedAt: since,
      cpuCount: 4,
      cpu: { userNs: 1, kernelNs: 2, idleNs: 3, iowaitNs: 4 },
      memory: { totalKib: 10, freeKib: 5, buffersKib: 1, cachedKib: 2 },
    });

    const response = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/resources',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      collectedAt: since.toISOString(),
      cpuCount: 4,
      cpu: { userNs: 1, kernelNs: 2, idleNs: 3, iowaitNs: 4 },
      memory: { totalKib: 10, freeKib: 5, buffersKib: 1, cachedKib: 2 },
    });
    expect(inventory.readHostResources).toHaveBeenCalledWith('host-1');
  });

  it('answers 503 for the resources of a host that is not connected', async () => {
    inventory.readHostResources.mockRejectedValue(
      new LibvirtAdapterError('HostUnavailable'),
    );

    const response = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/resources',
    });

    expect(response.statusCode).toBe(503);
  });

  it('creates a host and returns the public key and the suggested line', async () => {
    hosts.create.mockResolvedValue({ ...host, ...key });

    const response = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts',
      payload: { name: 'KVM 1', address: 'kvm1.example.com', username: 'root' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ id: 'host-1', ...key });
    expect(response.body).not.toContain('PRIVATE KEY');
    expect(hosts.create).toHaveBeenCalledWith({
      name: 'KVM 1',
      address: 'kvm1.example.com',
      username: 'root',
    });
  });

  it('rejects a bad address, port, pool size, fingerprint and unknown fields', async () => {
    for (const payload of [
      { name: 'x', address: 'a b', username: 'root' },
      { name: 'x', address: 'a', username: 'root', port: 70000 },
      { name: 'x', address: 'a', username: 'root', poolSize: 5 },
      { name: 'x', address: 'a', username: 'root', hostKeyFingerprint: 'abc' },
      { name: 'x', address: 'a', username: 'root', privateKey: 'x' },
    ]) {
      const response = await server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts',
        payload,
      });
      expect(response.statusCode).toBe(400);
    }
    expect(hosts.create).not.toHaveBeenCalled();
  });

  it('updates, removes and accepts a host key', async () => {
    hosts.update.mockResolvedValue(host);
    expect(
      (
        await server.inject({
          method: 'PATCH',
          url: '/virtual-machines/hosts/host-1',
          payload: { name: 'Renamed', enabled: false },
        })
      ).statusCode,
    ).toBe(200);
    expect(hosts.update).toHaveBeenCalledWith('host-1', {
      name: 'Renamed',
      enabled: false,
    });

    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/virtual-machines/hosts/host-1/accept-host-key',
          payload: { fingerprint },
        })
      ).statusCode,
    ).toBe(204);
    expect(hosts.acceptHostKey).toHaveBeenCalledWith('host-1', fingerprint);

    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/virtual-machines/hosts/host-1/accept-host-key',
          payload: { fingerprint: 'nope' },
        })
      ).statusCode,
    ).toBe(400);

    expect(
      (
        await server.inject({
          method: 'DELETE',
          url: '/virtual-machines/hosts/host-1',
        })
      ).statusCode,
    ).toBe(204);
    expect(hosts.remove).toHaveBeenCalledWith('host-1');
  });

  it('connects to a host now and returns the host', async () => {
    hosts.reconnect.mockResolvedValue(host);
    const response = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts/host-1/reconnect',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: host.id, kind: 'ssh' });
    expect(hosts.reconnect).toHaveBeenCalledWith('host-1');
  });

  it('passes the from= addresses of the request to the public-key response and the re-key', async () => {
    hosts.getPublicKey.mockResolvedValue(key);
    hosts.rekey.mockResolvedValue({ ...key, pending: true });

    const read = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/public-key?from=192.0.2.10,198.51.100.0/24',
    });
    expect(read.json()).toEqual(key);
    expect(hosts.getPublicKey).toHaveBeenCalledWith('host-1', {
      from: ['192.0.2.10', '198.51.100.0/24'],
    });

    const rekey = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts/host-1/rekey',
    });
    expect(rekey.statusCode).toBe(200);
    expect(rekey.json()).toMatchObject({ pending: true });
    expect(hosts.rekey).toHaveBeenCalledWith('host-1', { from: undefined });

    const bad = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/public-key?from=1.2.3.4%22,command=%22x',
    });
    expect(bad.statusCode).toBe(400);
  });

  it.each([
    ['NotFound', 404],
    ['Unsupported', 422],
    ['ConnectionLost', 503],
    ['Denied', 502],
  ] as const)('maps %s to %i', async (kind, status) => {
    hosts.getPublicKey.mockRejectedValue(new LibvirtAdapterError(kind));

    const response = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/public-key',
    });

    expect(response.statusCode).toBe(status);
  });

  it('answers 503 for a create or re-key without a keyring', async () => {
    hosts.create.mockRejectedValue(new ServiceUnavailableException());
    hosts.rekey.mockRejectedValue(new ServiceUnavailableException());

    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/virtual-machines/hosts',
          payload: { name: 'x', address: 'a', username: 'root' },
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/virtual-machines/hosts/host-1/rekey',
        })
      ).statusCode,
    ).toBe(503);
  });
});

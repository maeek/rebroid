import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  LibvirtAdapterError,
  type HostSummary,
  LIBVIRT_INVENTORY,
} from '@rebroid/libvirt-adapter/contracts';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import { HostsController } from './hosts.controller';

const since = new Date('2026-12-16T10:00:00.000Z');
const host: HostSummary = {
  id: 'host-1',
  name: 'KVM 1',
  color: 'teal',
  kind: 'agent',
  state: {
    state: 'unreachable',
    since,
    reason: {
      code: 'connection-refused',
      message: 'The host refused the connection.',
    },
  },
  enabled: true,
  virtualMachines: true,
  docker: true,
  agent: {
    version: '0.8.0',
    address: '192.0.2.10',
    duplicate: { at: since, address: '192.0.2.11' },
    services: ['libvirt', 'engine'],
    compatibility: {
      standing: 'behind',
      supportedFrom: 'v1.0.0',
      missing: ['engine.containers.restart'],
    },
  },
  openEnrolment: {
    refusal: { reason: 'incompatible', at: since, address: '192.0.2.12' },
  },
  ssh: null,
};
const fingerprint = `SHA256:${'B'.repeat(43)}`;
const sshHost: HostSummary = {
  ...host,
  kind: 'ssh',
  agent: null,
  ssh: {
    address: 'kvm1.example.com',
    port: 22,
    username: 'root',
    pinnedFingerprint: fingerprint,
    presentedFingerprint: null,
    keyAuthorized: false,
  },
};
const key = {
  publicKey: 'ssh-ed25519 AAAA',
  authorizedKey: 'restrict,port-forwarding ssh-ed25519 AAAA rebroid-KVM-1',
  suggestedSshdConfig: 'Match User root',
  pending: false,
};

describe('HostsController', () => {
  let server: NestFastifyApplication;
  const hosts = {
    list: vi.fn(),
    agentCommand: vi.fn(),
    createAgentHost: vi.fn(),
    createSshHost: vi.fn(),
    enrol: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    acceptHostKey: vi.fn(),
    reconnect: vi.fn(),
    getPublicKey: vi.fn(),
    rekey: vi.fn(),
  };

  const inventory = { readHostResources: vi.fn() };

  let on: Set<string>;

  beforeEach(async () => {
    on = new Set(['feature.virtual-machines', 'feature.docker']);
    for (const method of Object.values(hosts)) method.mockReset();
    inventory.readHostResources.mockReset();
    server = await serveControllers({
      controllers: [HostsController],
      providers: [
        { provide: LIBVIRT_HOSTS, useValue: hosts },
        { provide: LIBVIRT_INVENTORY, useValue: inventory },
      ],
      features: {
        isEnabled: (key) => on.has(key),
        assertEnabled: (key) => {
          if (!on.has(key)) throw new ServiceUnavailableException();
        },
      },
    });
  });

  afterEach(() => server.close());

  describe('while virtual machines are off', () => {
    const call = (method: 'GET' | 'POST', path: string, payload?: object) =>
      server.inject({ method, url: `/virtual-machines/hosts${path}`, payload });

    beforeEach(() => on.delete('feature.virtual-machines'));

    it('keeps the hosts for Docker', async () => {
      hosts.list.mockReturnValue([host]);
      expect((await call('GET', '')).statusCode).toBe(200);

      on.clear();
      expect((await call('GET', '')).statusCode).toBe(503);
    });

    it.each<Parameters<typeof call>>([
      ['GET', '/host-1/resources'],
      ['GET', '/host-1/public-key'],
      ['POST', '/host-1/rekey'],
      ['POST', '/host-1/reconnect'],
      ['POST', '/host-1/accept-host-key', { fingerprint }],
      [
        'POST',
        '',
        { kind: 'ssh', name: 'KVM', address: 'kvm1', username: 'root' },
      ],
    ])('refuses what only libvirt has: %s %s', async (...request) => {
      expect((await call(...request)).statusCode).toBe(503);
      expect(hosts.createSshHost).not.toHaveBeenCalled();
    });
  });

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
        agent: {
          ...host.agent,
          duplicate: { at: since.toISOString(), address: '192.0.2.11' },
        },
        openEnrolment: {
          refusal: {
            reason: 'incompatible',
            at: since.toISOString(),
            address: '192.0.2.12',
          },
        },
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
      collectedAtMs: since.getTime(),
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

  const enrolment = {
    command: 'docker run ...',
    compose: 'services: ...',
    expiresAt: since,
  };
  const enrolmentDto = {
    command: 'docker run ...',
    compose: 'services: ...',
    expiresAt: since.toISOString(),
  };

  it('shows the command that starts an agent', async () => {
    hosts.agentCommand.mockReturnValue({
      command: 'docker run <token>',
      compose: 'services: <token>',
    });

    const url = '/virtual-machines/hosts/agent-command';
    for (const [query, virtualMachines, docker] of [
      ['', true, false],
      ['?docker=true', true, true],
      ['?virtualMachines=false&docker=true', false, true],
    ]) {
      const response = await server.inject({
        method: 'GET',
        url: `${url}${query}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        command: 'docker run <token>',
        compose: 'services: <token>',
      });
      expect(hosts.agentCommand).toHaveBeenLastCalledWith({
        virtualMachines,
        docker,
      });
    }

    const bad = await server.inject({ method: 'GET', url: `${url}?docker=1` });
    expect(bad.statusCode).toBe(400);
    expect(hosts.agentCommand).toHaveBeenCalledTimes(3);
  });

  it('adds a host and answers with its enrolment command', async () => {
    hosts.createAgentHost.mockResolvedValue({ host, enrolment });

    const response = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts',
      payload: {
        kind: 'agent',
        name: ' KVM 1 ',
        address: ' rebroid.example.com',
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      host: { id: 'host-1', kind: 'agent' },
      enrolment: enrolmentDto,
      publicKey: null,
    });
    expect(hosts.createAgentHost).toHaveBeenCalledWith({
      name: 'KVM 1',
      address: 'rebroid.example.com',
      virtualMachines: true,
      docker: false,
    });
  });

  it('passes on that an agent is there for the Docker engine of its host', async () => {
    hosts.createAgentHost.mockResolvedValue({ host, enrolment });
    hosts.enrol.mockResolvedValue(enrolment);
    const address = 'rebroid.example.com';
    for (const [path, payload] of [
      [
        '',
        {
          kind: 'agent',
          name: 'KVM 1',
          address,
          virtualMachines: false,
          docker: true,
        },
      ],
      ['/host-1/enrolment', { address, docker: true }],
    ] as const) {
      const response = await server.inject({
        method: 'POST',
        url: `/virtual-machines/hosts${path}`,
        payload,
      });
      expect(response.statusCode).toBeLessThan(300);
    }
    expect(hosts.createAgentHost).toHaveBeenCalledWith({
      name: 'KVM 1',
      address,
      virtualMachines: false,
      docker: true,
    });
    expect(hosts.enrol).toHaveBeenCalledWith('host-1', address, {
      docker: true,
    });
  });

  it('adds an SSH host and answers with the key to authorize', async () => {
    hosts.createSshHost.mockResolvedValue({ host: sshHost, publicKey: key });

    const response = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts',
      payload: {
        kind: 'ssh',
        name: 'KVM 1',
        address: 'kvm1.example.com',
        username: 'root',
      },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      host: { id: 'host-1', kind: 'ssh', agent: null, ssh: sshHost.ssh },
      enrolment: null,
      publicKey: key,
    });
    expect(hosts.createSshHost).toHaveBeenCalledWith({
      name: 'KVM 1',
      address: 'kvm1.example.com',
      username: 'root',
    });
  });

  it('rejects a new host of no known kind, with bad fields or with fields of the other kind', async () => {
    const ssh = { kind: 'ssh', name: 'x', address: 'a', username: 'root' };
    for (const payload of [
      { name: 'x', address: 'rebroid.example.com' },
      { kind: 'local', name: 'x', address: 'rebroid.example.com' },
      {
        kind: 'agent',
        name: 'x',
        address: 'rebroid.example.com',
        username: 'root',
      },
      { ...ssh, address: 'a b' },
      { ...ssh, port: 70000 },
      { ...ssh, poolSize: 3 },
      { ...ssh, hostKeyFingerprint: 'abc' },
      { ...ssh, username: undefined },
      { ...ssh, privateKey: 'x' },
    ]) {
      const response = await server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts',
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toHaveProperty(
        'fields',
        payload.kind === undefined || payload.kind === 'local'
          ? ['kind']
          : [expect.any(String)],
      );
    }
    expect(hosts.createAgentHost).not.toHaveBeenCalled();
    expect(hosts.createSshHost).not.toHaveBeenCalled();
  });

  it('answers 503 when the key of an SSH host cannot be sealed', async () => {
    hosts.createSshHost.mockRejectedValue(new ServiceUnavailableException());
    hosts.rekey.mockRejectedValue(new ServiceUnavailableException());
    const created = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts',
      payload: { kind: 'ssh', name: 'x', address: 'a', username: 'root' },
    });
    const rekeyed = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts/host-1/rekey',
    });
    expect([created.statusCode, rekeyed.statusCode]).toEqual([503, 503]);
  });

  it('refuses null for a field of an update, which would clear it', async () => {
    for (const field of [
      'name',
      'enabled',
      'address',
      'port',
      'username',
      'hostKeyFingerprint',
    ]) {
      const response = await server.inject({
        method: 'PATCH',
        url: '/virtual-machines/hosts/host-1',
        payload: { [field]: null },
      });
      expect([field, response.statusCode]).toEqual([field, 400]);
    }
    expect(hosts.update).not.toHaveBeenCalled();
  });

  it('accepts a host key', async () => {
    const accept = (value: string) =>
      server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts/host-1/accept-host-key',
        payload: { fingerprint: value },
      });

    expect((await accept(fingerprint)).statusCode).toBe(204);
    expect(hosts.acceptHostKey).toHaveBeenCalledWith('host-1', fingerprint);
    expect((await accept('nope')).statusCode).toBe(400);
  });

  it('connects to an SSH host now and returns it', async () => {
    hosts.reconnect.mockResolvedValue(sshHost);
    const response = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts/host-1/reconnect',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: 'host-1', kind: 'ssh' });
    expect(hosts.reconnect).toHaveBeenCalledWith('host-1');
  });

  it('passes the from= addresses to the public key and the new key', async () => {
    hosts.getPublicKey.mockResolvedValue(key);
    hosts.rekey.mockResolvedValue({ ...key, pending: true });

    const read = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/public-key?from=192.0.2.10,198.51.100.0/24',
    });
    expect(read.json()).toEqual(key);
    expect(hosts.getPublicKey).toHaveBeenCalledWith('host-1', [
      '192.0.2.10',
      '198.51.100.0/24',
    ]);

    await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/public-key?from=192.0.2.10&from=192.0.2.11',
    });
    expect(hosts.getPublicKey).toHaveBeenLastCalledWith('host-1', [
      '192.0.2.10',
      '192.0.2.11',
    ]);

    const rekey = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts/host-1/rekey',
    });
    expect(rekey.statusCode).toBe(200);
    expect(rekey.json()).toMatchObject({ pending: true });
    expect(hosts.rekey).toHaveBeenCalledWith('host-1', undefined);

    const bad = await server.inject({
      method: 'GET',
      url: '/virtual-machines/hosts/host-1/public-key?from=1.2.3.4%22,command=%22x',
    });
    expect(bad.statusCode).toBe(400);
  });

  it('makes a new enrolment command', async () => {
    hosts.enrol.mockResolvedValue(enrolment);

    const response = await server.inject({
      method: 'POST',
      url: '/virtual-machines/hosts/host-1/enrolment',
      payload: { address: '[2001:db8::1]:8444' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(enrolmentDto);
    expect(hosts.enrol).toHaveBeenCalledWith('host-1', '[2001:db8::1]:8444', {
      docker: false,
    });
  });

  it('refuses an enrolment without an agent address', async () => {
    for (const address of ['', 'rebroid.example.com:0', 3444]) {
      const response = await server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts/host-1/enrolment',
        payload: { address },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ fields: ['address'] });
    }
    expect(hosts.enrol).not.toHaveBeenCalled();
  });

  it('updates and removes a host', async () => {
    hosts.update.mockResolvedValue(host);
    const updated = await server.inject({
      method: 'PATCH',
      url: '/virtual-machines/hosts/host-1',
      payload: { name: 'Renamed', enabled: false },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ id: 'host-1', kind: 'agent' });
    expect(hosts.update).toHaveBeenCalledWith('host-1', {
      name: 'Renamed',
      enabled: false,
    });

    await server.inject({
      method: 'PATCH',
      url: '/virtual-machines/hosts/host-1',
      payload: { address: 'kvm2.example.com', port: 2222, username: 'admin' },
    });
    expect(hosts.update).toHaveBeenLastCalledWith('host-1', {
      address: 'kvm2.example.com',
      port: 2222,
      username: 'admin',
    });

    const removed = await server.inject({
      method: 'DELETE',
      url: '/virtual-machines/hosts/host-1',
    });
    expect(removed.statusCode).toBe(204);
    expect(hosts.remove).toHaveBeenCalledWith('host-1');
  });

  it('rejects an update without a change, with a bad name or with an unknown field', async () => {
    for (const payload of [
      {},
      { name: ' ' },
      { enabled: 'no' },
      { address: 'a b' },
      { port: 0 },
      { hostKeyFingerprint: 'abc' },
      { name: 'x', poolSize: 3 },
    ]) {
      const response = await server.inject({
        method: 'PATCH',
        url: '/virtual-machines/hosts/host-1',
        payload,
      });
      expect(response.statusCode).toBe(400);
    }
    expect(hosts.update).not.toHaveBeenCalled();
  });

  it.each([
    ['NotFound', 404],
    ['Unsupported', 422],
    ['ConnectionLost', 503],
    ['Denied', 502],
  ] as const)('maps %s to %i', async (kind, status) => {
    hosts.remove.mockRejectedValue(new LibvirtAdapterError(kind));

    const response = await server.inject({
      method: 'DELETE',
      url: '/virtual-machines/hosts/host-1',
    });

    expect(response.statusCode).toBe(status);
  });
});

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  type HostSummary,
  LIBVIRT_INVENTORY,
} from '@rebroid/libvirt-adapter/contracts';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { LIBVIRT_HOSTS } from '../../libvirt/contracts/libvirt-hosts.port';
import { ZONES } from '../../zones/contracts/zones.port';
import { openZones } from '../../zones/testing/open-zones';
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
const key = {
  publicKey: 'ssh-ed25519 AAAA',
  authorizedKey: 'restrict,port-forwarding ssh-ed25519 AAAA rebroid-KVM-1',
  suggestedSshdConfig: 'Match User root',
  pending: false,
};

describe('HostsController', () => {
  let server: NestFastifyApplication;
  const hosts = {
    listShown: vi.fn(),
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
  const zones = {
    ...openZones(),
    addHost: vi.fn(),
    removeHost: vi.fn(),
    assertExist: vi.fn(),
  };

  let on: Set<string>;

  beforeEach(async () => {
    on = new Set([
      'feature.virtual-machines',
      'feature.docker',
      'feature.agents',
    ]);
    for (const method of Object.values(hosts)) method.mockReset();
    inventory.readHostResources.mockReset();
    for (const method of [zones.addHost, zones.removeHost, zones.assertExist])
      method.mockReset();
    server = await serveControllers({
      controllers: [HostsController],
      providers: [
        { provide: LIBVIRT_HOSTS, useValue: hosts },
        { provide: LIBVIRT_INVENTORY, useValue: inventory },
        { provide: ZONES, useValue: zones },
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
      hosts.listShown.mockReturnValue([host]);
      expect((await call('GET', '')).statusCode).toBe(200);

      on.clear();
      expect((await call('GET', '')).statusCode).toBe(503);
    });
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
    for (const [query, virtualMachines, docker, containerWorkspaces] of [
      ['', true, false, false],
      ['?docker=true', true, true, false],
      [
        '?virtualMachines=false&docker=true&containerWorkspaces=true',
        false,
        true,
        true,
      ],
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
        containerWorkspaces,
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
      containerWorkspaces: false,
    });
  });

  it('puts a new host into its zones, and adds none for a zone that is gone', async () => {
    hosts.createAgentHost.mockResolvedValue({ host, enrolment });
    const add = (zoneIds?: string[]) =>
      server.inject({
        method: 'POST',
        url: '/virtual-machines/hosts',
        payload: {
          kind: 'agent',
          name: 'KVM 1',
          address: 'rebroid.example.com',
          zoneIds,
        },
      });
    await add();
    expect(zones.addHost).toHaveBeenLastCalledWith('host-1', undefined);
    await add(['default']);
    expect(zones.addHost).toHaveBeenLastCalledWith('host-1', ['default']);

    hosts.createAgentHost.mockClear();
    zones.assertExist.mockImplementation(() => {
      throw new BadRequestException();
    });
    expect((await add(['default'])).statusCode).toBe(400);
    expect(hosts.createAgentHost).not.toHaveBeenCalled();

    await server.inject({
      method: 'DELETE',
      url: '/virtual-machines/hosts/host-1',
    });
    expect(zones.removeHost).toHaveBeenCalledWith('host-1');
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
});

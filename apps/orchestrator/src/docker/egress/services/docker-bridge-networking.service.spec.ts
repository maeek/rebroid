import { describe, it, expect, vi } from 'vitest';
import { DockerBridgeNetworkingService } from './docker-bridge-networking.service';

const setup = (
  info: unknown,
  networks: { Name: string }[] = [{ Name: 'bridge' }],
  bridge: string | null = 'docker0',
) => {
  const engine = {
    info: vi.fn(() =>
      info instanceof Error ? Promise.reject(info) : Promise.resolve(info),
    ),
    docker: { listNetworks: vi.fn().mockResolvedValue(networks) },
    read: vi.fn((operation: () => Promise<unknown>) => operation()),
    errorMessage: (error: unknown) => (error as Error).message,
  };
  const egressNetworks = {
    getBridgeInterface: vi.fn().mockResolvedValue(bridge),
  };
  return {
    engine,
    egressNetworks,
    service: new DockerBridgeNetworkingService(
      engine as never,
      egressNetworks as never,
    ),
  };
};

const rootful = {
  OperatingSystem: 'Debian GNU/Linux 13',
  Plugins: { Network: ['bridge', 'host', 'macvlan', 'null'] },
};

describe('DockerBridgeNetworkingService', () => {
  it('reports bridge networking on a rootful engine with resolvable bridges', async () => {
    const { service, engine, egressNetworks } = setup(rootful, [
      { Name: 'rebroid-platform' },
      { Name: 'bridge' },
    ]);
    await expect(service.bridgeNetworking()).resolves.toEqual({
      available: true,
      reason: null,
    });
    expect(engine.docker.listNetworks).toHaveBeenCalledWith(
      expect.objectContaining({ filters: { driver: ['bridge'] } }),
    );
    expect(egressNetworks.getBridgeInterface).toHaveBeenCalledWith('bridge');
  });

  it.each([
    ['a rootless engine', { ...rootful, Rootless: true }, 'rootless'],
    [
      'Docker Desktop',
      { ...rootful, OperatingSystem: 'Docker Desktop' },
      'virtual machine',
    ],
    [
      'an engine without the bridge driver',
      { ...rootful, Plugins: { Network: ['host', 'null'] } },
      'bridge network driver',
    ],
  ])('is unavailable on %s', async (_case, info, reason) => {
    const { service } = setup(info);
    await expect(service.bridgeNetworking()).resolves.toEqual({
      available: false,
      reason: expect.stringContaining(reason),
    });
  });

  it('is unavailable when no bridge network exists or its interface is unknown', async () => {
    await expect(
      setup(rootful, []).service.bridgeNetworking(),
    ).resolves.toEqual({
      available: false,
      reason: expect.stringContaining('bridge network'),
    });
    await expect(
      setup(rootful, [{ Name: 'podman' }], null).service.bridgeNetworking(),
    ).resolves.toEqual({
      available: false,
      reason: expect.stringContaining('interface'),
    });
  });

  it('is unavailable while the engine cannot be reached', async () => {
    await expect(
      setup(new Error('connect ENOENT')).service.bridgeNetworking(),
    ).resolves.toEqual({
      available: false,
      reason: expect.stringContaining('connect ENOENT'),
    });
  });
});

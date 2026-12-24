import type { ConfigService } from '@nestjs/config';
import { isRequestRejection } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerErrorClassifier } from '@rebroid/engine-adapter';
import { fakeEnginePorts } from '@rebroid/engine-adapter/testing';
import type { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { createLocalEnginePorts } from '../../hosts/local-engine-ports';
import { DockerPlatformNetworksService } from './docker-platform-networks.service';

const networkId = 'n'.repeat(64);
const containerId = 'c'.repeat(64);

const dockerError = (statusCode: number, message: string) =>
  Object.assign(new Error(message), { statusCode });

const setup = ({
  networkLabels = {},
  containerLabels = {},
  attached = true,
  disconnect = jest.fn(() => Promise.resolve()),
  networkInspect,
}: {
  networkLabels?: Record<string, string>;
  containerLabels?: Record<string, string>;
  attached?: boolean;
  disconnect?: jest.Mock;
  networkInspect?: jest.Mock;
} = {}) => {
  const errors = new DockerErrorClassifier();
  const network = {
    inspect:
      networkInspect ??
      jest.fn(() =>
        Promise.resolve({
          Id: networkId,
          Name: 'media',
          Driver: 'bridge',
          Labels: networkLabels,
          Containers: attached ? { [containerId]: {} } : {},
        }),
      ),
    disconnect,
  };
  const container = {
    inspect: jest.fn(() =>
      Promise.resolve({
        Id: containerId,
        Name: '/jellyfin',
        Image: 'sha256:abc',
        Config: {
          Hostname: 'jellyfin',
          Image: 'jellyfin/jellyfin',
          Labels: containerLabels,
        },
        NetworkSettings: {
          Networks: attached ? { media: { NetworkID: networkId } } : {},
        },
      }),
    ),
  };
  const engine = {
    docker: {
      getNetwork: jest.fn(() => network),
      getContainer: jest.fn(() => container),
    },
    orchestratorHostname: 'a1b2c3d4e5f6',
    resourcePrefix: 'rebroid',
    read: jest.fn((operation: () => Promise<unknown>) => operation()),
    mutate: jest.fn((operation: () => Promise<unknown>) => operation()),
    isDockerNotFound: (error: unknown) => errors.isDockerNotFound(error),
    isDockerConflict: (error: unknown) => errors.isDockerConflict(error),
    isDockerForbidden: (error: unknown) => errors.isDockerForbidden(error),
    isContainerAlreadyDisconnectedFromNetwork: (error: unknown) =>
      errors.isContainerAlreadyDisconnectedFromNetwork(error),
  } as unknown as DockerEngineService;
  const config = {
    get: jest.fn((key: string) =>
      key === 'app.displaySidecar.containerName'
        ? 'rebroid-display-sidecar'
        : undefined,
    ),
  } as unknown as ConfigService;
  const service = new DockerPlatformNetworksService(
    engine,
    createLocalEnginePorts(engine, {} as DockerInventoryService, config),
  );
  return { service, engine, network };
};

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected a rejection.');
};

describe('DockerPlatformNetworksService.detachPlatformNetworkContainer', () => {
  it('detaches through the mutation queue, keyed by network and container', async () => {
    const { service, engine, network } = setup();

    await expect(
      service.detachPlatformNetworkContainer(networkId, 'jellyfin'),
    ).resolves.toEqual({ networkId, containerId, detached: true });

    expect(network.disconnect).toHaveBeenCalledWith({
      Container: containerId,
      Force: false,
    });
    expect(engine.mutate).toHaveBeenCalledWith(
      expect.any(Function),
      expect.stringContaining('Detach platform container'),
      {
        resources: [
          'network:media',
          `network:${networkId}`,
          `container:${containerId}`,
        ],
      },
    );
  });

  it('refuses a device container without touching Docker', async () => {
    const { service, network } = setup({
      containerLabels: {
        'com.rebroid.managed': 'true',
        'com.rebroid.application-id': 'app-1',
      },
    });

    const error = await rejection(
      service.detachPlatformNetworkContainer(networkId, containerId),
    );

    expect(isRequestRejection(error, 'conflict')).toBe(true);
    expect((error as Error).message).toMatch(/device's network settings/);
    expect(network.disconnect).not.toHaveBeenCalled();
  });

  it('refuses an egress network', async () => {
    const { service, network } = setup({
      networkLabels: {
        'com.rebroid.managed': 'true',
        'com.rebroid.component': 'egress-network',
      },
    });

    const error = await rejection(
      service.detachPlatformNetworkContainer(networkId, containerId),
    );

    expect((error as Error).message).toMatch(/Delete the egress gateway/);
    expect(network.disconnect).not.toHaveBeenCalled();
  });

  it('answers not found for a missing network', async () => {
    const { service } = setup({
      networkInspect: jest.fn(() =>
        Promise.reject(dockerError(404, 'network media not found')),
      ),
    });

    const error = await rejection(
      service.detachPlatformNetworkContainer(networkId, containerId),
    );

    expect(isRequestRejection(error, 'not_found')).toBe(true);
    expect((error as Error).message).toBe('This network no longer exists.');
  });

  it('answers a conflict when the container is not attached', async () => {
    const { service, network } = setup({ attached: false });

    const error = await rejection(
      service.detachPlatformNetworkContainer(networkId, containerId),
    );

    expect(isRequestRejection(error, 'conflict')).toBe(true);
    expect((error as Error).message).toMatch(/is not attached to media/);
    expect(network.disconnect).not.toHaveBeenCalled();
  });

  it('keeps Docker refusals out of the message', async () => {
    const { service } = setup({
      disconnect: jest.fn(() =>
        Promise.reject(dockerError(403, 'internal driver detail /var/run')),
      ),
    });

    const error = await rejection(
      service.detachPlatformNetworkContainer(networkId, containerId),
    );

    expect(isRequestRejection(error, 'conflict')).toBe(true);
    expect((error as Error).message).toBe(
      'Docker refused to detach jellyfin from media.',
    );
  });
});

describe('DockerPlatformNetworksService.removePlatformNetwork', () => {
  const service = () => {
    const { ports } = fakeEnginePorts();
    return new DockerPlatformNetworksService({} as DockerEngineService, ports);
  };

  it('answers with the network it was asked for', async () => {
    await expect(service().removePlatformNetwork('empty')).resolves.toEqual({
      id: 'empty',
      removed: true,
    });
  });

  it.each([
    ['in use', 'lab', 'conflict'],
    ['that is gone', 'gone', 'not_found'],
  ])('refuses a network %s', async (_, network, rejection) => {
    await expect(
      service().removePlatformNetwork(network),
    ).rejects.toMatchObject({ rejection });
  });
});

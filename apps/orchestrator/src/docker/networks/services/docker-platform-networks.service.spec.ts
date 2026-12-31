import { describe, it, expect, vi, type Mock } from 'vitest';
import { isRequestRejection } from '../../../common/errors/request-rejected.error';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerErrorClassifier } from '@rebroid/engine-adapter';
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
  disconnect = vi.fn(() => Promise.resolve()),
  networkInspect,
  detachableContainer = async () => containerId,
}: {
  networkLabels?: Record<string, string>;
  containerLabels?: Record<string, string>;
  attached?: boolean;
  disconnect?: Mock;
  networkInspect?: Mock;
  detachableContainer?: (id: string) => Promise<string>;
} = {}) => {
  const errors = new DockerErrorClassifier();
  const network = {
    inspect:
      networkInspect ??
      vi.fn(() =>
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
    inspect: vi.fn(() =>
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
      getNetwork: vi.fn(() => network),
      getContainer: vi.fn(() => container),
    },
    orchestratorHostname: 'a1b2c3d4e5f6',
    resourcePrefix: 'rebroid',
    read: vi.fn((operation: () => Promise<unknown>) => operation()),
    mutate: vi.fn((operation: () => Promise<unknown>) => operation()),
    isDockerNotFound: (error: unknown) => errors.isDockerNotFound(error),
    isDockerConflict: (error: unknown) => errors.isDockerConflict(error),
    isDockerForbidden: (error: unknown) => errors.isDockerForbidden(error),
    finishBeforeExit: () => {},
    isContainerAlreadyDisconnectedFromNetwork: (error: unknown) =>
      errors.isContainerAlreadyDisconnectedFromNetwork(error),
  } as unknown as DockerEngineService;
  const service = new DockerPlatformNetworksService(
    engine,
    createLocalEnginePorts(engine, {} as DockerInventoryService),
    { ordinaryContainer: vi.fn(), detachableContainer },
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
  it('keeps Docker refusals out of the message', async () => {
    const { service } = setup({
      disconnect: vi.fn(() =>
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

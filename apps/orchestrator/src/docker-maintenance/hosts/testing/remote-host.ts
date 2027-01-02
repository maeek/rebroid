import { vi } from 'vitest';
import {
  androidKind,
  resourceLabels,
  type EngineRef,
} from '@rebroid/engine-adapter/contracts';
import {
  fakeContainer,
  fakeEnginePorts,
  fakeVolume,
  seededEngineState,
} from '@rebroid/engine-adapter/testing';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import type {
  DockerHostsPort,
  RemoteDockerHost,
} from '../../../docker/contracts/docker-hosts.port';
import type { HostVolumeSizesPort } from '../../../docker/contracts/docker-volume-sizes.port';

export const farHostId = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10';
/** A device of this installation. The other host has a container and a volume with its label. */
export const localDeviceId = '0b8f8c1e-54c5-4d0f-8a35-1f3f3c1f7a11';

/** One other host, connected, whose engine is in memory. */
export const openRemoteHost = () => {
  const state = seededEngineState();
  const labels = {
    [resourceLabels.managed]: 'true',
    [resourceLabels.kind]: androidKind,
    [resourceLabels.reference]: localDeviceId,
    [resourceLabels.component]: 'runtime',
  };
  const device = fakeContainer({
    name: 'device',
    image: 'redroid/redroid:14',
    labels,
    volumes: ['device-data'],
  });
  state.containers.push(device);
  state.volumes.push(fakeVolume('device-data', labels));
  state.attach(state.network('lab'), device);

  const engine = fakeEnginePorts({ hostId: farHostId, state });
  const { ports } = engine;
  const inventory: Pick<
    RemoteDockerHost['inventory'],
    'listContainers' | 'listImages' | 'listNetworks' | 'listVolumes'
  > = {
    listContainers: () => ports.containers.list(farHostId),
    listImages: () => ports.images.list(farHostId),
    listNetworks: () => ports.networks.list(farHostId),
    listVolumes: () => ports.volumes.list(farHostId),
  };
  const readRemoteLogs = vi.fn<
    (
      ...args: [
        EngineRef,
        { tail: number; sinceSeconds: number | null },
        number,
      ]
    ) => ReturnType<DockerHostsPort['readRemoteLogs']>
  >(async () => [{ stream: 'stdout', timestamp: null, text: 'Ready.' }]);
  const hosts: DockerHostsPort = {
    list: async () => [],
    isKnown: (hostId) => hostId === farHostId,
    remote: (hostId) => {
      if (hostId !== farHostId)
        throw new RequestRejectedError(
          'not_found',
          'There is no Docker host with this id.',
        );
      return {
        ports,
        inventory: inventory as RemoteDockerHost['inventory'],
      };
    },
    readRemoteLogs,
    engine: async (hostId) => {
      const { ports: found } = hosts.remote(hostId);
      const { name, details, dataRoot, storageDriver, ...info } =
        await found.system.info(hostId);
      return {
        ...info,
        hostname: name,
        dataRoot: dataRoot ?? null,
        storageDriver: storageDriver ?? null,
        details: details ?? null,
      };
    },
  };
  /** What was measured of its volumes. */
  const sizes = {
    getCachedVolumeSizes: async (names: readonly string[]) =>
      names.map((volumeName) => ({
        volumeName,
        bytes: 4_096,
        measuredAt: '2026-12-13T12:00:00.000Z',
        state: 'measured' as const,
        failure: null,
      })),
    requestVolumeSizeMeasurement: async (names: readonly string[] = []) => {
      await ports.volumes.measureSizes(farHostId, [...names]);
      return { queued: true as const, volumeCount: names.length };
    },
    cancelVolumeSizeMeasurement: vi.fn(() => ({
      cancelled: false,
      volumeCount: 0,
    })),
    measureAllVolumeSizes: async () => ({ measured: 0 }),
    isMeasuring: vi.fn(() => false),
    forgetVolume: vi.fn(async () => {}),
  } satisfies HostVolumeSizesPort;
  /** How often a method of the ports was called. */
  const callsOf = (name: string) =>
    engine.calls.filter(({ method }) => method === name).length;
  return { hosts, sizes, engine, state, readRemoteLogs, callsOf };
};

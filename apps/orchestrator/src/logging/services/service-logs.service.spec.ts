import { describe, it, expect, vi } from 'vitest';
import type { DockerEgressAdapterPort } from '../../docker/contracts/docker-egress-adapter.port';
import type { DockerPlatformContainersPort } from '../../docker/contracts/docker-platform-containers.port';
import { markEngineUnavailable } from '../../common/errors/engine-unavailable';
import type { PlatformContainer } from '../../docker/docker.types';
import { mergeNewest, ServiceLogsService } from './service-logs.service';

const container = (id: string, service: string): PlatformContainer =>
  ({
    id,
    shortId: id,
    names: [`deploy-${service}-1`],
    state: 'running',
    labels: {
      'com.docker.compose.project': 'deploy',
      'com.docker.compose.service': service,
    },
  }) as unknown as PlatformContainer;

const line = (timestamp: string, text: string) => ({
  stream: 'stdout' as const,
  timestamp,
  text,
});

describe('ServiceLogsService', () => {
  const egress = {
    listAdapterGatewayIds: vi.fn().mockRejectedValue(new Error('no engine')),
    adapterContainerName: (id: string) => `adapter-${id}`,
  } as unknown as DockerEgressAdapterPort;
  const features = { isInstalled: () => true } as never;

  it('merges the sources by time and keeps the newest lines', async () => {
    const containers = {
      listPlatformContainers: vi
        .fn()
        .mockResolvedValue([
          container('own', 'rebroid'),
          container('display', 'display-sidecar'),
        ]),
      getServiceContainerLogEntries: vi.fn((id: string) =>
        Promise.resolve(
          id === 'own'
            ? [
                line('2026-12-01T00:00:01Z', 'a'),
                line('2026-12-01T00:00:03Z', 'c'),
              ]
            : [
                line('2026-12-01T00:00:02Z', 'b'),
                line('2026-12-01T00:00:04Z', 'd'),
              ],
        ),
      ),
    } as unknown as DockerPlatformContainersPort;

    const result = await new ServiceLogsService(
      containers,
      egress,
      features,
      'own',
    ).read(3, 60);

    expect(containers.getServiceContainerLogEntries).toHaveBeenCalledWith(
      'own',
      3,
      60,
    );
    expect(
      result.entries.map(({ containerId, text }) => `${containerId}:${text}`),
    ).toEqual(['display:b', 'own:c', 'display:d']);
    expect(result.sources).toEqual([
      expect.objectContaining({ component: 'rebroid', available: true }),
      expect.objectContaining({
        component: 'display-sidecar',
        available: true,
      }),
    ]);
  });

  it('marks a source it could not read without failing the others or exposing the error', async () => {
    const containers = {
      listPlatformContainers: vi
        .fn()
        .mockResolvedValue([
          container('own', 'rebroid'),
          container('ocr', 'ocr-sidecar'),
        ]),
      getServiceContainerLogEntries: vi.fn((id: string) =>
        id === 'ocr'
          ? Promise.reject(new Error('secret upstream detail'))
          : Promise.resolve([line('2026-12-01T00:00:01Z', 'ok')]),
      ),
    } as unknown as DockerPlatformContainersPort;

    const result = await new ServiceLogsService(
      containers,
      egress,
      features,
      'own',
    ).read();

    expect(result.entries).toHaveLength(1);
    expect(result.sources[1]).toMatchObject({
      component: 'ocr-sidecar',
      available: false,
    });
    expect(JSON.stringify(result)).not.toContain('secret upstream detail');
  });

  it('answers without sources when there is no engine or it cannot be reached', async () => {
    const error = new Error('connect ENOENT /var/run/docker.sock');
    markEngineUnavailable(error);
    const listPlatformContainers = vi.fn().mockRejectedValue(error);
    const containers = {
      listPlatformContainers,
    } as unknown as DockerPlatformContainersPort;
    const read = (installed: boolean) =>
      new ServiceLogsService(containers, egress, {
        isInstalled: () => installed,
      } as never).read();

    await expect(read(false)).resolves.toEqual({
      collectedAt: expect.any(String),
      sources: [],
      entries: [],
      unavailable: 'feature_unsupported',
    });
    expect(listPlatformContainers).not.toHaveBeenCalled();
    await expect(read(true)).resolves.toMatchObject({
      sources: [],
      entries: [],
      unavailable: 'container_engine_unavailable',
    });
  });

  it('names an engine that never answers before the web gives up', async () => {
    vi.useFakeTimers();
    const silent = () => new Promise<never>(() => undefined);
    const logs = new ServiceLogsService(
      {
        listPlatformContainers: silent,
      } as unknown as DockerPlatformContainersPort,
      { listAdapterGatewayIds: silent } as unknown as DockerEgressAdapterPort,
      features,
    ).read();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(logs).resolves.toMatchObject({
      unavailable: 'container_engine_unavailable',
    });
    vi.useRealTimers();
  });

  it('keeps source order for lines written at the same time', () => {
    const at = '2026-12-01T00:00:01.000000000Z';
    expect(
      mergeNewest(
        [
          {
            source: { containerId: 'a' },
            entries: [line(at, '1'), line(at, '2')],
          },
          { source: { containerId: 'b' }, entries: [line(at, '3')] },
        ],
        10,
      ).map(({ text }) => text),
    ).toEqual(['1', '2', '3']);
  });
});

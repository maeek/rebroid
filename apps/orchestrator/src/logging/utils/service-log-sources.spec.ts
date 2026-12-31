import { describe, it, expect } from 'vitest';
import type { PlatformContainer } from '../../docker/docker.types';
import {
  maxEgressAdapterSources,
  resolveServiceLogSources,
} from './service-log-sources';

const container = (
  id: string,
  name: string,
  labels: Record<string, string> = {},
): PlatformContainer => ({
  id,
  shortId: id.slice(0, 12),
  names: [name],
  image: 'image',
  imageId: 'sha256:image',
  command: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  state: 'running',
  status: 'Up',
  labels,
  managed: false,
  orphaned: false,
  kind: null,
  applicationId: null,
  component: null,
  ports: [],
  networks: [],
});

const compose = (project: string, service: string) => ({
  'com.docker.compose.project': project,
  'com.docker.compose.service': service,
});

describe('resolveServiceLogSources', () => {
  it("finds the orchestrator's container, its project's services and the egress adapters", () => {
    const sources = resolveServiceLogSources(
      [
        container(
          'aaaaaaaaaaaa1',
          'deploy-rebroid-1',
          compose('deploy', 'rebroid'),
        ),
        container(
          'bbb',
          'rebroid-display-sidecar',
          compose('deploy', 'display-sidecar'),
        ),
        container(
          'ccc',
          'deploy-ocr-sidecar-1',
          compose('deploy', 'ocr-sidecar'),
        ),
        container(
          'ddd',
          'other-ocr-sidecar-1',
          compose('other', 'ocr-sidecar'),
        ),
        container('eee', 'deploy-jellyfin-1', compose('deploy', 'jellyfin')),
        container('fff', 'rebroid-egress-adapter-g1'),
      ],
      {
        ownHostname: 'aaaaaaaaaaaa',
        egressAdapterNames: ['rebroid-egress-adapter-g1'],
      },
    );
    expect(
      sources.map(({ component, containerId }) => [component, containerId]),
    ).toEqual([
      ['rebroid', 'aaaaaaaaaaaa1'],
      ['display-sidecar', 'bbb'],
      ['ocr-sidecar', 'ccc'],
      ['egress-adapter', 'fff'],
    ]);
  });

  it('reads only its own container outside Compose and nothing outside a container', () => {
    const containers = [
      container('abc123', 'rebroid'),
      container(
        'def456',
        'deploy-ocr-sidecar-1',
        compose('deploy', 'ocr-sidecar'),
      ),
    ];
    expect(
      resolveServiceLogSources(containers, {
        ownHostname: 'abc123',
        egressAdapterNames: [],
      }).map(({ component }) => component),
    ).toEqual(['rebroid']);
    expect(
      resolveServiceLogSources(containers, {
        ownHostname: 'laptop',
        egressAdapterNames: [],
      }),
    ).toEqual([]);
  });

  it('caps the egress adapters it reads', () => {
    const names = Array.from(
      { length: maxEgressAdapterSources + 2 },
      (_, index) => `adapter-${index}`,
    );
    expect(
      resolveServiceLogSources(
        names.map((name) => container(name, name)),
        { ownHostname: 'none', egressAdapterNames: names },
      ),
    ).toHaveLength(maxEgressAdapterSources);
  });
});

import { describe, it, expect } from 'vitest';
import type { PlatformContainer } from '../../docker/docker.types';
import { resolveServiceLogSources } from './service-log-sources';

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
});

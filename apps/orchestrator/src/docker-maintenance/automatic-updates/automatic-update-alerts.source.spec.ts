import type { AlertLimits } from '../../alerts/contracts/alert-sources.port';
import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AutomaticUpdateAlertsSource } from './automatic-update-alerts.source';
import type { AutomaticUpdatesRepository } from './automatic-updates.repository';

const limits: AlertLimits = new Map([
  ['container.update', { limit: null, minutes: null }],
]);
const about = (hostId: string, target: string) => ({
  kind: 'container.update' as const,
  hostId,
  target,
});

describe(AutomaticUpdateAlertsSource.name, () => {
  const rowOf = (hostId: string, containerName: string, result: string) => ({
    hostId,
    containerName,
    containerId: `id of ${containerName}`,
    result,
  });
  const isEnabled = jest.fn(() => true);
  const enabled = jest.fn();
  const source = new AutomaticUpdateAlertsSource(
    [],
    { isEnabled } as unknown as FeatureFlagsService,
    {
      enabled,
      resultOf: ({ result }: { result: string }) => result,
    } as unknown as AutomaticUpdatesRepository,
    {
      list: async () => [
        { id: 'local', name: 'This host', isLocal: true },
        { id: 'nas', name: 'nas', isLocal: false },
      ],
    } as unknown as DockerHostsPort,
  );

  beforeEach(() => {
    enabled.mockResolvedValue([
      rowOf('local', 'web', 'rolled-back'),
      rowOf('nas', 'db', 'uncertain'),
      rowOf('nas', 'cache', 'updating'),
      rowOf('nas', 'waits', 'waiting'),
      rowOf('nas', 'proxy', 'updated'),
      rowOf('off', 'web', 'failed'),
    ]);
  });

  it('tells of updates that did not end well', async () => {
    const { found } = await source.check(limits);
    expect(found).toEqual([
      {
        ...about('local', 'web'),
        hostName: null,
        targetId: 'id of web',
        reason: 'rolled-back',
      },
      {
        ...about('nas', 'db'),
        hostName: 'nas',
        targetId: 'id of db',
        reason: 'uncertain',
      },
    ]);
    await expect(source.check(new Map())).resolves.toMatchObject({ found: [] });
  });

  it('ends when the container is up to date or is not updated any more', async () => {
    const { endOf } = await source.check(limits);
    expect(endOf(about('nas', 'proxy'))).toBe('recovered');
    expect(endOf(about('nas', 'waits'))).toBeNull();
    expect(endOf(about('nas', 'removed'))).toBe('gone');
    expect(endOf(about('off', 'web'))).toBe('gone');
    isEnabled.mockReturnValueOnce(false);
    const off = await source.check(limits);
    expect(off.endOf(about('local', 'web'))).toBe('gone');
  });
});

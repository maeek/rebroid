import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import type { AlertLimits } from '../../alerts/contracts/alert-sources.port';
import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { hostEnginesOver } from '../hosts/testing/host-engines';
import { ContainerAlertsSource } from './container-alerts.source';

const limits: AlertLimits = new Map([
  ['container.failed', { limit: null, minutes: null }],
  ['container.unhealthy', { limit: null, minutes: 2 }],
]);
const start = Date.parse('2026-12-29T12:00:00Z');

describe('ContainerAlertsSource', () => {
  let isEnabled: Mock;
  let listOwn: Mock;
  let listRemote: Mock;
  let hosts: { id: string; name: string; isLocal: boolean; state: string }[];
  let source: ContainerAlertsSource;

  beforeEach(() => {
    isEnabled = vi.fn(() => true);
    listOwn = vi.fn().mockResolvedValue([]);
    listRemote = vi.fn().mockResolvedValue([]);
    hosts = [
      { id: 'local', name: 'This host', isLocal: true, state: 'connected' },
      { id: 'nas', name: 'nas', isLocal: false, state: 'connected' },
    ];
    const port = {
      list: () => Promise.resolve(hosts),
      remote: () => ({ inventory: { listContainers: listRemote } }),
    };
    source = new ContainerAlertsSource(
      [],
      { isEnabled } as unknown as FeatureFlagsService,
      hostEnginesOver({
        containers: { listPlatformContainers: listOwn },
        hosts: port,
      }),
      port as unknown as DockerHostsPort,
    );
  });

  const row = (state: string, status: string, more: object = {}) => ({
    id: 'one',
    names: ['web'],
    managed: false,
    kind: null,
    state,
    status,
    ...more,
  });
  const running = row('running', 'Up 5 minutes');
  const crashed = row('exited', 'Exited (1) 5 seconds ago');
  const looping = row('restarting', 'Restarting (1) 3 seconds ago');

  const look = (minutes: number, own: object[]) => {
    listOwn.mockResolvedValue(own);
    return source.check(limits, new Date(start + minutes * 60_000));
  };
  const failure = {
    kind: 'container.failed',
    hostId: 'local',
    target: 'web',
  } as const;

  it('tells of a container that it saw run and that ended with an error', async () => {
    expect((await look(0, [crashed])).found).toEqual([]);
    await look(1, [running]);
    const { found } = await look(2, [crashed]);
    expect(found).toEqual([
      {
        ...failure,
        hostName: null,
        targetId: 'one',
        reason: 'exited',
        value: 1,
      },
    ]);
  });

  it.each([0, 130, 137, 143])(
    'takes exit code %i for a container that was stopped',
    async (code) => {
      await look(0, [running]);
      const stopped = row('exited', `Exited (${code}) 1 second ago`);
      const check = await look(1, [stopped]);
      expect(check.found).toEqual([]);
      expect(check.endOf(failure)).toBe('gone');
    },
  );

  it('tells of a container in a loop until it has run for a while', async () => {
    expect((await look(0, [looping])).found).toEqual([]);
    expect((await look(1, [looping])).found).toMatchObject([
      { reason: 'restarting' },
    ]);
    const up = await look(2, [running]);
    expect(up.found).toEqual([]);
    expect(up.endOf(failure)).toBeNull();
    expect((await look(5, [running])).endOf(failure)).toBe('recovered');
  });

  it('waits before it tells of an unhealthy one', async () => {
    const unhealthy = row('running', 'Up 5 minutes (unhealthy)');
    const subject = { ...failure, kind: 'container.unhealthy' } as const;
    expect((await look(0, [unhealthy])).found).toEqual([]);
    expect((await look(2, [unhealthy])).found).toMatchObject([subject]);
    const starting = row('running', 'Up 1 second (health: starting)');
    expect((await look(3, [starting])).endOf(subject)).toBeNull();
    const healthy = row('running', 'Up 1 minute (healthy)');
    expect((await look(4, [healthy])).endOf(subject)).toBe('recovered');
  });

  it('leaves the containers of machines to their kind', async () => {
    const own = { managed: true, kind: 'android' };
    await look(0, [{ ...running, ...own }]);
    expect((await look(1, [{ ...crashed, ...own }])).found).toEqual([]);
  });

  it('holds the alerts of an engine that does not answer', async () => {
    const remote = { ...failure, hostId: 'nas' };
    listRemote.mockRejectedValue(new Error('gone'));
    expect((await look(0, [])).endOf(remote)).toBeNull();
    hosts[1].state = 'unreachable';
    expect((await look(1, [])).endOf(remote)).toBeNull();
    hosts.pop();
    expect((await look(2, [])).endOf(remote)).toBe('gone');
  });

  it('asks no engine while Docker is off', async () => {
    isEnabled.mockReturnValue(false);
    expect((await look(0, [crashed])).endOf(failure)).toBe('gone');
    expect(listOwn).not.toHaveBeenCalled();
  });
});

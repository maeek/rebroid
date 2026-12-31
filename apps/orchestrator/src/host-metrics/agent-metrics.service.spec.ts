import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AgentLinkError, type AgentStatus } from '@rebroid/agent-protocol';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import type { HostAgentsPort } from '../host-agents/contracts/host-agents.port';
import { AgentMetricsService } from './agent-metrics.service';

const remote = '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01';
const container = {
  from: '2026-12-28T12:00:00.000Z',
  to: '2026-12-28T13:00:00.000Z',
  bucketSeconds: 30,
  retentionDays: 14,
  at: [1_800_000_000],
  history: {
    cpuPercent: [12],
    memoryBytes: [500],
    memoryLimitBytes: [null],
    receivedBytesPerSecond: [null],
    sentBytesPerSecond: [null],
    readBytesPerSecond: [null],
    writtenBytesPerSecond: [null],
  },
};

describe('AgentMetricsService', () => {
  let service: AgentMetricsService;
  const call = vi.fn();
  const stop = vi.fn();
  const isEnabled = vi.fn();
  let say: (status: AgentStatus) => void;
  let changed: () => void;

  beforeEach(() => {
    vi.resetAllMocks();
    isEnabled.mockReturnValue(true);
    service = new AgentMetricsService(
      { isEnabled, subscribe: () => stop } as unknown as FeatureFlagsService,
      {
        hosts: () => [{ id: remote, name: 'Attic', enabled: true }],
        subscribeHosts: (listener: () => void) => {
          changed = listener;
          return stop;
        },
        consumer: () => ({
          accept: (_id: string, listener: typeof say) => {
            say = listener;
            return stop;
          },
        }),
      } as unknown as HostAgentsPort,
    );
    service.onApplicationBootstrap();
  });
  afterEach(() => service.onModuleDestroy());

  const connect = (services: string[]) =>
    say({
      status: 'connected',
      session: { services, call },
    } as unknown as AgentStatus);

  it('passes on the history that the agent keeps', async () => {
    connect(['host', 'engine']);
    call.mockResolvedValue({ result: container });
    await expect(
      service.containerMetrics(remote, 'web', '7d'),
    ).resolves.toEqual(container);
    expect(call).toHaveBeenCalledWith(
      'host.containerMetrics',
      [remote, 'web', '7d'],
      expect.anything(),
    );
  });

  it('knows since when an agent has been away', () => {
    expect(service.isFollowed(remote)).toBe(true);
    const since = service.awaySince(remote);
    expect(since).toBeInstanceOf(Date);
    say({ status: 'disconnected' });
    expect(service.awaySince(remote)).toBe(since);
    connect(['host']);
    expect(service.awaySince(remote)).toBeNull();
    // One that was never set up did not go away.
    say({ status: 'not-enrolled' });
    expect(service.awaySince(remote)).toBeNull();
  });

  it('refuses an answer that no host can give', async () => {
    connect(['host']);
    call.mockResolvedValue({ result: { at: 'always' } });
    await expect(service.hostMetrics(remote, '1h')).rejects.toMatchObject({
      rejection: 'unavailable',
    });
    await expect(service.containerUsage(remote)).resolves.toEqual([]);
  });

  it('says why a host has no history to show', async () => {
    const read = (id: string) => service.hostMetrics(id, '1h');
    const nothing = { now: null, at: [], retentionDays: null };
    await expect(read(remote)).resolves.toMatchObject({
      state: 'away',
      ...nothing,
    });
    await expect(
      service.containerMetrics(remote, 'web', '1h'),
    ).rejects.toMatchObject({ message: 'This host is not connected.' });
    connect(['libvirt', 'engine']);
    await expect(read(remote)).resolves.toMatchObject({
      state: 'unsupported',
      ...nothing,
    });
    await expect(
      service.containerMetrics(remote, 'web', '1h'),
    ).rejects.toMatchObject({ message: expect.stringContaining('too old') });
    // One over SSH is not among the hosts with an agent.
    await expect(
      read('00000000-0000-4000-8000-000000000000'),
    ).resolves.toMatchObject({ state: 'unsupported' });
    expect(call).not.toHaveBeenCalled();
  });

  it('calls a host away that leaves while it is asked', async () => {
    connect(['host']);
    call.mockImplementation(() => {
      say({ status: 'connecting' });
      return Promise.reject(new Error('gone'));
    });
    await expect(service.hostMetrics(remote, '1h')).resolves.toMatchObject({
      state: 'away',
    });
  });

  it('tells an agent how to measure, also one that comes back later', async () => {
    const settings = {
      keepHistory: true,
      sampleSeconds: 60 as const,
      retentionDays: 30,
    };
    const behind = (reason: string) => [{ id: remote, name: 'Attic', reason }];
    call.mockResolvedValue({ result: null });
    connect(['host']);
    // Nobody chose anything, so it stays as it was started.
    expect(call).not.toHaveBeenCalled();
    expect(service.hostsBehind()).toEqual([]);

    say({ status: 'disconnected' });
    await service.configure(settings);
    expect(call).not.toHaveBeenCalled();
    expect(service.hostsBehind()).toEqual(behind('away'));

    connect(['host']);
    await new Promise(setImmediate);
    expect(call).toHaveBeenCalledWith(
      'host.configureMetrics',
      [remote, settings],
      expect.anything(),
    );
    expect(service.hostsBehind()).toEqual([]);

    call.mockRejectedValue(new AgentLinkError('unsupported'));
    await service.configure({ ...settings, retentionDays: 14 });
    expect(service.hostsBehind()).toEqual(behind('outdated'));

    call.mockRejectedValue(new AgentLinkError('timeout'));
    await service.configure({ ...settings, retentionDays: 14 });
    expect(service.hostsBehind()).toEqual(behind('failed'));
  });

  it('leaves an agent alone when nothing uses its host', () => {
    isEnabled.mockReturnValue(false);
    changed();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

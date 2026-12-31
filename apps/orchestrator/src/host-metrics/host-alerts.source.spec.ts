import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { HostMetrics, HostUsage } from '@rebroid/core/contracts/metrics';
import type { AlertLimits } from '../alerts/contracts/alert-sources.port';
import type { HostAgentsPort } from '../host-agents/contracts/host-agents.port';
import type { AgentMetricsService } from './agent-metrics.service';
import { HostAlertsSource } from './host-alerts.source';
import type { HostMetricsService } from './host-metrics.service';
import { isSustained } from './sustained';

const now = new Date('2026-12-29T12:00:00Z');
const end = now.getTime() / 1_000;
/** Every 30 s, the newest 10 s ago. */
const times = (count: number) =>
  Array.from({ length: count }, (_, i) => end - 10 - (count - 1 - i) * 30);

describe('isSustained', () => {
  const rule = { limit: 90, minutes: 5 };
  const at = times(20);
  const all = (value: number) => at.map(() => value);

  it('needs every value of the whole time', () => {
    expect(isSustained(at, all(90), rule, 30, now)).toBe(true);
    expect(isSustained(at, all(89), rule, 30, now)).toBe(false);
    const dip = all(95);
    dip[15] = 40;
    expect(isSustained(at, dip, rule, 30, now)).toBe(false);
    // Before the last five minutes it does not matter.
    const earlier = all(95);
    earlier[2] = 40;
    expect(isSustained(at, earlier, rule, 30, now)).toBe(true);
  });

  it('does not take time that nobody measured for use', () => {
    expect(isSustained(times(6), all(95), rule, 30, now)).toBe(false);
    const gap = at.filter((_, i) => i < 12 || i > 15);
    expect(isSustained(gap, all(95), rule, 30, now)).toBe(false);
    expect(isSustained([], [], rule, 30, now)).toBe(false);
  });
});

describe('HostAlertsSource', () => {
  const metrics = vi.fn<(...args: [string]) => Promise<HostMetrics>>();
  const awaySince = vi.fn<(...args: [string]) => Date | null>();
  const source = new HostAlertsSource(
    [],
    {
      hosts: () => [
        { id: 'nas', name: 'nas' },
        { id: 'off', name: 'off' },
      ],
    } as unknown as HostAgentsPort,
    {
      isFollowed: (id: string) => id === 'nas',
      awaySince,
    } as unknown as AgentMetricsService,
    { metrics } as unknown as HostMetricsService,
  );
  const limits: AlertLimits = new Map([
    ['host.cpu', { limit: 90, minutes: 5 }],
    ['host.temperature', { limit: 85, minutes: 5 }],
    ['host.disk', { limit: 90, minutes: null }],
    ['host.away', { limit: null, minutes: 5 }],
  ]);

  const measured = (
    cpu: number,
    usage: Partial<HostUsage> = {},
  ): HostMetrics => {
    const at = times(20);
    return {
      state: 'measured',
      at,
      now: { cpuPercent: cpu, cpuCelsius: null, disks: [], ...usage },
      history: {
        cpuPercent: at.map(() => cpu),
        cpuCelsius: at.map(() => usage.cpuCelsius ?? null),
      },
    } as unknown as HostMetrics;
  };

  beforeEach(() => {
    awaySince.mockReset().mockReturnValue(null);
    metrics.mockReset().mockResolvedValue(measured(20));
  });

  it('finds a busy, hot host and each full disk by itself', async () => {
    metrics.mockImplementation((id) =>
      Promise.resolve(
        id === 'nas'
          ? measured(97, {
              cpuCelsius: 88,
              disks: [
                { device: 'small', usedBytes: 95, totalBytes: 100 },
                { device: 'large', usedBytes: 10, totalBytes: 9_000 },
              ],
            })
          : measured(20),
      ),
    );
    const { found } = await source.check(limits, now);
    expect(found).toMatchObject([
      { kind: 'host.cpu', hostId: 'nas', hostName: 'nas', value: 97 },
      { kind: 'host.temperature', value: 88 },
      { kind: 'host.disk', target: 'small', value: 95 },
    ]);
    expect(metrics).not.toHaveBeenCalledWith('off', expect.anything());
  });

  it('ends an alert only well below the limit', async () => {
    const endOf = async (cpu: number) => {
      metrics.mockResolvedValue(measured(cpu));
      const check = await source.check(limits, now);
      return check.endOf({ kind: 'host.cpu', hostId: 'nas', target: null });
    };
    await expect(endOf(87)).resolves.toBeNull();
    await expect(endOf(84)).resolves.toBe('recovered');
  });

  it('tells of a host that stays away, and holds what it had', async () => {
    metrics.mockResolvedValue({ state: 'away', now: null } as HostMetrics);
    const cpu = { kind: 'host.cpu', hostId: 'nas', target: null } as const;
    const away = { ...cpu, kind: 'host.away' } as const;
    awaySince.mockImplementation((id) =>
      id === 'nas' ? new Date(now.getTime() - 4 * 60_000) : null,
    );
    const before = await source.check(limits, now);
    expect(before.found).toEqual([]);
    expect(before.endOf(cpu)).toBeNull();
    expect(before.endOf(away)).toBeNull();

    const later = new Date(now.getTime() + 60_000);
    const { found } = await source.check(limits, later);
    expect(found).toMatchObject([{ kind: 'host.away', hostName: 'nas' }]);

    awaySince.mockReturnValue(null);
    expect((await source.check(limits, later)).endOf(away)).toBe('recovered');
  });

  it('drops the alerts of a host that was removed and of a disk that is gone', async () => {
    const { endOf } = await source.check(limits, now);
    expect(endOf({ kind: 'host.cpu', hostId: 'old', target: null })).toBe(
      'gone',
    );
    expect(endOf({ kind: 'host.disk', hostId: 'nas', target: 'usb' })).toBe(
      'gone',
    );
  });
});

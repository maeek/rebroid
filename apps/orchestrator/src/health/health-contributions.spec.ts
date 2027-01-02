import { describe, it, expect, vi } from 'vitest';
import type { HealthContribution } from './contracts/health-contribution';
import { HealthContributionRegistry } from './health-contribution.registry';
import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

const healthy = { ok: true, status: 'healthy', message: 'Healthy' } as const;

const setup = () => {
  const enabled = new Set<string>(['feature.ocr']);
  const featureSubscribers = new Set<() => void>();
  const features = {
    isEnabled: (key: string) => key === 'feature.android' || enabled.has(key),
    subscribe: (subscriber: () => void) => {
      featureSubscribers.add(subscriber);
      return () => featureSubscribers.delete(subscriber);
    },
  };
  const registry = new HealthContributionRegistry(features as never);
  const docker = {
    displaySidecarSummaryHealth: vi.fn().mockResolvedValue(healthy),
    dockerHealth: vi.fn().mockResolvedValue(healthy),
    runtimeSuitabilityHealth: vi.fn().mockResolvedValue(healthy),
    displaySidecarHealth: vi.fn().mockResolvedValue(healthy),
  };
  const diagnostics = new OrchestratorDiagnosticsService(
    docker as never,
    { health: vi.fn().mockResolvedValue(healthy) } as never,
    { health: vi.fn().mockResolvedValue(healthy) } as never,
    { subscribeDiagnosticInputs: () => () => undefined } as never,
    features as never,
    { isInstalled: () => true } as never,
    registry,
  );
  const toggle = (key: string, on: boolean) => {
    if (on) enabled.add(key);
    else enabled.delete(key);
    featureSubscribers.forEach((subscriber) => subscriber());
  };
  return { diagnostics, registry, toggle, docker };
};

const contribution = (
  probe: HealthContribution['probe'],
  overrides: Partial<HealthContribution> = {},
): HealthContribution => ({
  key: 'test-backend',
  features: ['feature.ocr'],
  unavailableMessage: 'Test backend is unavailable.',
  probe,
  ...overrides,
});

const contributed = (reading: { services: object }) =>
  (reading.services as Record<string, unknown>)['test-backend'];

it('shows a throwing probe as offline with the safe message', async () => {
  const { diagnostics, registry } = setup();
  registry.register(
    contribution(async () => {
      throw new Error('open /home/secret/key: denied');
    }),
  );
  const reading = await diagnostics.read(false);
  expect(contributed(reading)).toEqual({
    'test-backend': {
      ok: false,
      status: 'offline',
      message: 'Test backend is unavailable.',
    },
  });
  expect(reading.ok).toBe(true);
});

it('shows a probe that outlives its deadline as offline', async () => {
  vi.useFakeTimers();
  const { diagnostics, registry } = setup();
  registry.register(
    contribution(() => new Promise(() => undefined), {
      deadlineMs: { summary: 500 },
    }),
  );
  const reading = diagnostics.read(true);
  await vi.advanceTimersByTimeAsync(500);
  expect(contributed(await reading)).toMatchObject({
    'test-backend': { status: 'offline' },
  });
});

it('reuses summary samples and probes afresh for full readings', async () => {
  vi.useFakeTimers();
  const { diagnostics, registry } = setup();
  const probe = vi.fn().mockResolvedValue({ one: healthy });
  registry.register(contribution(probe));
  await Promise.all([diagnostics.read(true), diagnostics.read(true)]);
  vi.advanceTimersByTime(4_999);
  await diagnostics.read(true);
  expect(probe).toHaveBeenCalledTimes(1);
  await diagnostics.read(false);
  expect(probe).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1);
  await diagnostics.read(true);
  expect(probe).toHaveBeenCalledTimes(3);
});

it('refuses keys that collide with built-in services or another contribution', () => {
  const { registry } = setup();
  const probe = async () => ({});
  expect(() =>
    registry.register(contribution(probe, { key: 'docker' })),
  ).toThrow();
  const unregister = registry.register(contribution(probe));
  expect(() => registry.register(contribution(probe))).toThrow();
  unregister();
  expect(() => registry.register(contribution(probe))).not.toThrow();
});

describe('latency', () => {
  it('drops the cached sample when the contribution unregisters', async () => {
    const { diagnostics, registry } = setup();
    const probe = vi.fn().mockResolvedValue({ one: healthy });
    registry.register(contribution(probe))();
    await diagnostics.read(true);
    const again = vi.fn().mockResolvedValue({ two: healthy });
    registry.register(contribution(again));
    expect(contributed(await diagnostics.read(true))).toEqual({ two: healthy });
  });
});

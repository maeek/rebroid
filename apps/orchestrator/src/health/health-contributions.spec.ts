import type { HealthContribution } from './contracts/health-contribution';
import { HealthContributionRegistry } from './health-contribution.registry';
import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

const healthy = { ok: true, status: 'healthy', message: 'Healthy' } as const;
const unhealthy = { ok: false, status: 'unhealthy', message: 'Down' } as const;

const setup = () => {
  const enabled = new Set<string>(['feature.ocr']);
  const featureSubscribers = new Set<() => void>();
  const features = {
    isEnabled: (key: string) => enabled.has(key),
    subscribe: (subscriber: () => void) => {
      featureSubscribers.add(subscriber);
      return () => featureSubscribers.delete(subscriber);
    },
  };
  const registry = new HealthContributionRegistry(features as never);
  const docker = {
    displaySidecarSummaryHealth: jest.fn().mockResolvedValue(healthy),
    dockerHealth: jest.fn().mockResolvedValue(healthy),
    runtimeSuitabilityHealth: jest.fn().mockResolvedValue(healthy),
    displaySidecarHealth: jest.fn().mockResolvedValue(healthy),
  };
  const diagnostics = new OrchestratorDiagnosticsService(
    docker as never,
    { health: jest.fn().mockResolvedValue(healthy) } as never,
    { health: jest.fn().mockResolvedValue(healthy) } as never,
    { subscribeDiagnosticInputs: () => () => undefined } as never,
    registry,
  );
  const toggle = (key: string, on: boolean) => {
    if (on) enabled.add(key);
    else enabled.delete(key);
    featureSubscribers.forEach((subscriber) => subscriber());
  };
  return { diagnostics, registry, toggle };
};

const contribution = (
  probe: HealthContribution['probe'],
  overrides: Partial<HealthContribution> = {},
): HealthContribution => ({
  key: 'test-backend',
  feature: 'feature.ocr',
  unavailableMessage: 'Test backend is unavailable.',
  probe,
  ...overrides,
});

const contributed = (reading: { services: object }) =>
  (reading.services as Record<string, unknown>)['test-backend'];

afterEach(() => jest.useRealTimers());

it('reports every entry under its key in full and summary readings without changing ok', async () => {
  const { diagnostics, registry } = setup();
  registry.register(
    contribution(async () => ({ 'host-a': healthy, 'host-b': unhealthy })),
  );

  for (const summary of [false, true]) {
    const reading = await diagnostics.read(summary);
    expect(contributed(reading)).toEqual({
      'host-a': healthy,
      'host-b': unhealthy,
    });
    expect(reading.ok).toBe(true);
    expect(reading).toMatchObject({
      docker: true,
      runtime: true,
      display: true,
      firewall: true,
      ocr: true,
    });
  }
});

it('hides the contribution and skips its probe while the flag is off', async () => {
  const { diagnostics, registry, toggle } = setup();
  const probe = jest.fn().mockResolvedValue({ one: healthy });
  registry.register(contribution(probe, { feature: 'feature.firewall' }));

  expect((await diagnostics.read(true)).services).not.toHaveProperty(
    'test-backend',
  );
  expect(probe).not.toHaveBeenCalled();

  toggle('feature.firewall', true);
  expect((await diagnostics.read(true)).services).toHaveProperty(
    'test-backend',
  );
  toggle('feature.firewall', false);
  expect((await diagnostics.read(true)).services).not.toHaveProperty(
    'test-backend',
  );
});

it('shows a throwing probe as offline with the safe message', async () => {
  const { diagnostics, registry } = setup();
  registry.register(
    contribution(async () => {
      throw new Error('ssh: /home/secret/key denied');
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
  jest.useFakeTimers();
  const { diagnostics, registry } = setup();
  registry.register(
    contribution(() => new Promise(() => undefined), {
      deadlineMs: { summary: 500 },
    }),
  );
  const reading = diagnostics.read(true);
  await jest.advanceTimersByTimeAsync(500);
  expect(contributed(await reading)).toMatchObject({
    'test-backend': { status: 'offline' },
  });
});

it('reuses summary samples and probes afresh for full readings', async () => {
  jest.useFakeTimers();
  const { diagnostics, registry } = setup();
  const probe = jest.fn().mockResolvedValue({ one: healthy });
  registry.register(contribution(probe));
  await Promise.all([diagnostics.read(true), diagnostics.read(true)]);
  jest.advanceTimersByTime(4_999);
  await diagnostics.read(true);
  expect(probe).toHaveBeenCalledTimes(1);
  await diagnostics.read(false);
  expect(probe).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(1);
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

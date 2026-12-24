import type { HealthContribution } from './contracts/health-contribution';
import { HealthContributionRegistry } from './health-contribution.registry';
import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

const healthy = { ok: true, status: 'healthy', message: 'Healthy' } as const;
const unhealthy = { ok: false, status: 'unhealthy', message: 'Down' } as const;

const setup = () => {
  const enabled = new Set<string>(['feature.ocr']);
  const featureSubscribers = new Set<() => void>();
  const features = {
    isEnabled: (key: string) => key === 'feature.android' || enabled.has(key),
    isInstalled: () => true,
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
    features as never,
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

it('hides the contribution and skips its probe while all its flags are off', async () => {
  const { diagnostics, registry, toggle } = setup();
  const probe = jest.fn().mockResolvedValue({ one: healthy });
  registry.register(
    contribution(probe, {
      features: ['feature.firewall', 'feature.virtual-machines'],
    }),
  );

  expect((await diagnostics.read(true)).services).not.toHaveProperty(
    'test-backend',
  );
  expect(probe).not.toHaveBeenCalled();

  toggle('feature.firewall', true);
  expect((await diagnostics.read(true)).services).toHaveProperty(
    'test-backend',
  );
  toggle('feature.virtual-machines', true);
  toggle('feature.firewall', false);
  expect((await diagnostics.read(true)).services).toHaveProperty(
    'test-backend',
  );
  toggle('feature.virtual-machines', false);
  expect((await diagnostics.read(true)).services).not.toHaveProperty(
    'test-backend',
  );
});

it('always reports a contribution that names no feature', async () => {
  const { diagnostics, registry, toggle } = setup();
  registry.register(
    contribution(async () => ({ one: healthy }), { features: undefined }),
  );
  toggle('feature.ocr', false);
  expect(contributed(await diagnostics.read(true))).toEqual({ one: healthy });
});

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

describe('latency', () => {
  const builtInGate = () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    return { gate, release };
  };

  it('starts a contribution together with the built-in probes', async () => {
    const { diagnostics, registry, docker } = setup();
    const { gate, release } = builtInGate();
    docker.dockerHealth.mockImplementation(async () => {
      await gate;
      return healthy;
    });
    const probe = jest.fn().mockResolvedValue({ one: healthy });
    registry.register(contribution(probe));
    const reading = diagnostics.read(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(probe).toHaveBeenCalledTimes(1);
    release();
    expect(contributed(await reading)).toEqual({ one: healthy });
  });

  it('does not delay the built-in result past the contribution deadline', async () => {
    jest.useFakeTimers();
    const { diagnostics, registry, docker } = setup();
    docker.dockerHealth.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(healthy), 200)),
    );
    registry.register(
      contribution(() => new Promise(() => undefined), {
        deadlineMs: { summary: 10_000 },
      }),
    );
    let settled = false;
    const reading = diagnostics.read(true).then((result) => {
      settled = true;
      return result;
    });
    await jest.advanceTimersByTimeAsync(2_999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    const result = await reading;
    expect(result).toMatchObject({ docker: true, ok: true });
    expect(contributed(result)).toMatchObject({
      'test-backend': { status: 'offline' },
    });
  });

  it('answers when the built-ins do, if the contribution is quick', async () => {
    jest.useFakeTimers();
    const { diagnostics, registry, docker } = setup();
    docker.dockerHealth.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(healthy), 200)),
    );
    registry.register(contribution(async () => ({ one: healthy })));
    const reading = diagnostics.read(true);
    await jest.advanceTimersByTimeAsync(200);
    expect(contributed(await reading)).toEqual({ one: healthy });
  });

  it('drops the cached sample when the contribution unregisters', async () => {
    const { diagnostics, registry } = setup();
    const probe = jest.fn().mockResolvedValue({ one: healthy });
    registry.register(contribution(probe))();
    await diagnostics.read(true);
    const again = jest.fn().mockResolvedValue({ two: healthy });
    registry.register(contribution(again));
    expect(contributed(await diagnostics.read(true))).toEqual({ two: healthy });
  });
});

import type { OperationDeadline } from '../common/operation-deadline';
import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

const healthy = { ok: true, status: 'healthy', message: 'Healthy' } as const;
const disabled = { ok: true, status: 'disabled', message: 'Disabled' } as const;

const setup = () => {
  const flags = {
    engine: true,
    enabled: new Set(['feature.docker', 'feature.android']),
  };
  let flagsChanged!: () => void;
  const features = {
    isInstalled: () => flags.engine,
    isEnabled: (key: string) => flags.engine && flags.enabled.has(key),
    getManifest: () => ({
      features: ['feature.docker', 'feature.android', 'feature.ocr'].map(
        (key) => ({ key, enabled: flags.enabled.has(key) }),
      ),
    }),
    subscribe: (changed: () => void) => {
      flagsChanged = changed;
      return () => undefined;
    },
  };
  const docker = {
    displaySidecarSummaryHealth: jest.fn().mockResolvedValue(healthy),
    dockerHealth: jest.fn().mockResolvedValue(healthy),
    runtimeSuitabilityHealth: jest.fn().mockResolvedValue(healthy),
    displaySidecarHealth: jest.fn().mockResolvedValue(healthy),
  };
  const firewall = { health: jest.fn().mockResolvedValue(healthy) };
  const ocr = { health: jest.fn().mockResolvedValue(healthy) };
  let settingsChanged!: () => void;
  const unsubscribe = jest.fn();
  const settings = {
    subscribeDiagnosticInputs: (changed: () => void) => {
      settingsChanged = changed;
      return unsubscribe;
    },
  };
  const diagnostics = new OrchestratorDiagnosticsService(
    docker as never,
    firewall as never,
    ocr as never,
    settings as never,
    features as never,
  );
  return {
    flags,
    changeFlags: () => flagsChanged(),
    diagnostics,
    docker,
    firewall,
    ocr,
    unsubscribe,
    updateSettings: settingsChanged,
  };
};

afterEach(() => jest.useRealTimers());

it('coalesces concurrent summaries and reuses recent probes while full diagnostics probe afresh', async () => {
  jest.useFakeTimers();
  const { diagnostics, docker, firewall, ocr } = setup();
  await Promise.all([diagnostics.read(true), diagnostics.read(true)]);
  jest.advanceTimersByTime(4_999);
  await diagnostics.read(true);
  expect(docker.dockerHealth).toHaveBeenCalledTimes(1);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(1);
  expect(docker.displaySidecarSummaryHealth).toHaveBeenCalledTimes(1);
  expect(firewall.health).toHaveBeenCalledTimes(1);
  expect(ocr.health).toHaveBeenCalledTimes(1);

  await diagnostics.read(false);
  expect(docker.dockerHealth).toHaveBeenCalledTimes(2);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(2);
  expect(docker.displaySidecarHealth).toHaveBeenCalledTimes(1);
  expect(firewall.health).toHaveBeenCalledTimes(2);
  expect(ocr.health).toHaveBeenCalledTimes(2);

  jest.advanceTimersByTime(1);
  await diagnostics.read(true);
  expect(docker.dockerHealth).toHaveBeenCalledTimes(3);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(2);
  expect(docker.displaySidecarSummaryHealth).toHaveBeenCalledTimes(2);
  expect(firewall.health).toHaveBeenCalledTimes(3);
  expect(ocr.health).toHaveBeenCalledTimes(3);
});

it('uses a 60-second runtime summary only while Docker is reachable', async () => {
  jest.useFakeTimers();
  const { diagnostics, docker } = setup();
  await diagnostics.read(true);

  jest.advanceTimersByTime(5_000);
  docker.dockerHealth.mockResolvedValueOnce({ ...healthy, ok: false });
  expect((await diagnostics.read(true)).services.runtime.status).toBe(
    'offline',
  );

  jest.advanceTimersByTime(54_999);
  expect((await diagnostics.read(true)).runtime).toBe(true);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(1);
  await diagnostics.read(true);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(2);
});

it('fences a pending probe after a settings change and reports the current feature state', async () => {
  const { diagnostics, firewall, ocr, updateSettings, unsubscribe } = setup();
  let resolveOld!: (value: typeof healthy) => void;
  firewall.health.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
  );
  const first = diagnostics.read(true);
  firewall.health.mockResolvedValue(disabled);
  ocr.health.mockResolvedValue(disabled);
  updateSettings();
  const current = await diagnostics.read(true);
  resolveOld(healthy);
  expect(await first).toEqual(current);
  expect(current.services.firewall.status).toBe('disabled');
  expect(current.services.ocr.status).toBe('disabled');
  expect((await diagnostics.read(true)).services.firewall.status).toBe(
    'disabled',
  );
  expect(firewall.health).toHaveBeenCalledTimes(2);
  diagnostics.onModuleDestroy();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it('does not publish a settled probe from old settings while another probe is pending', async () => {
  const { diagnostics, docker, firewall, updateSettings } = setup();
  let settleDisplay!: (value: typeof healthy) => void;
  docker.displaySidecarSummaryHealth.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        settleDisplay = resolve;
      }),
  );
  const reading = diagnostics.read(true);
  await Promise.resolve();
  firewall.health.mockResolvedValue(disabled);
  updateSettings();
  settleDisplay(healthy);

  expect((await reading).services.firewall.status).toBe('disabled');
  expect(firewall.health).toHaveBeenCalledTimes(2);
  expect(docker.displaySidecarSummaryHealth).toHaveBeenCalledTimes(1);
});

it('retries a rejected probe on the next summary request', async () => {
  const { diagnostics, ocr } = setup();
  ocr.health.mockRejectedValueOnce(new Error('settings unavailable'));
  await expect(diagnostics.read(true)).rejects.toThrow('settings unavailable');
  await expect(diagnostics.read(true)).resolves.toMatchObject({ ocr: true });
  expect(ocr.health).toHaveBeenCalledTimes(2);
});

it('bounds summary Docker probes and retries a failed runtime probe before its healthy lifetime', async () => {
  jest.useFakeTimers();
  const { diagnostics, docker } = setup();
  const unhealthy = { ok: false, status: 'unhealthy', message: 'Slow' };
  docker.runtimeSuitabilityHealth.mockResolvedValue(unhealthy);

  await diagnostics.read(true);
  const [dockerOptions] = docker.dockerHealth.mock.calls[0] as [
    { deadline: { remainingMs(): number } },
  ];
  const [runtimeOptions] = docker.runtimeSuitabilityHealth.mock.calls[0] as [
    { deadline: { remainingMs(): number } },
  ];
  expect(dockerOptions.deadline.remainingMs()).toBeLessThanOrEqual(3_000);
  expect(runtimeOptions.deadline.remainingMs()).toBeLessThanOrEqual(3_000);

  await diagnostics.read(false);

  jest.advanceTimersByTime(5_001);
  await diagnostics.read(true);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(3);
});

it('answers full diagnostics and readiness while the engine is silent', async () => {
  jest.useFakeTimers();
  const { diagnostics, docker } = setup();
  const busy = { ok: false, status: 'unhealthy', message: 'No answer.' };
  docker.dockerHealth.mockImplementation(
    ({ deadline }: { deadline: OperationDeadline }) =>
      new Promise((resolve) =>
        setTimeout(() => resolve(busy), deadline.remainingMs()),
      ),
  );
  const readings = Promise.all([diagnostics.read(false), diagnostics.ready()]);
  await jest.advanceTimersByTimeAsync(5_000);
  expect(await readings).toMatchObject([
    { ok: false, services: { docker: busy } },
    { ok: false, services: { docker: busy } },
  ]);
});

const offline = { ok: false, status: 'offline', message: 'Offline' } as const;

it('checks the device runtime and display only while Android is on, and the engine only while there is one', async () => {
  const { diagnostics, docker, flags } = setup();
  for (const check of Object.values(docker)) check.mockResolvedValue(offline);
  const notChecked = { ok: false, status: 'disabled' };

  flags.engine = false;
  for (const summary of [false, true]) {
    expect(await diagnostics.read(summary)).toMatchObject({
      ok: true,
      docker: false,
      runtime: false,
      display: false,
      services: {
        docker: notChecked,
        runtime: notChecked,
        display: notChecked,
      },
    });
  }
  for (const check of Object.values(docker))
    expect(check).not.toHaveBeenCalled();

  flags.engine = true;
  flags.enabled.delete('feature.android');
  expect(await diagnostics.read(false)).toMatchObject({
    ok: false,
    services: { docker: offline, runtime: notChecked, display: notChecked },
  });
  docker.dockerHealth.mockResolvedValue(healthy);
  expect((await diagnostics.read(false)).ok).toBe(true);
  expect(docker.runtimeSuitabilityHealth).not.toHaveBeenCalled();
  expect(docker.displaySidecarHealth).not.toHaveBeenCalled();

  flags.enabled.add('feature.android');
  expect((await diagnostics.read(false)).ok).toBe(false);
});

it('reads every summary probe again after a feature change', async () => {
  const { diagnostics, docker, firewall, ocr, changeFlags } = setup();
  await diagnostics.read(true);
  changeFlags();
  await diagnostics.read(true);
  for (const probe of [
    docker.dockerHealth,
    docker.runtimeSuitabilityHealth,
    docker.displaySidecarSummaryHealth,
    firewall.health,
    ocr.health,
  ])
    expect(probe).toHaveBeenCalledTimes(2);
});

it('is ready without an engine only while Docker and Android are both turned off', async () => {
  const { diagnostics, docker, flags } = setup();
  await expect(diagnostics.ready()).resolves.toEqual({
    ok: true,
    services: { docker: healthy },
  });

  flags.engine = false;
  docker.dockerHealth.mockResolvedValue(offline);
  await expect(diagnostics.ready()).resolves.toEqual({
    ok: false,
    services: { docker: offline },
  });
  flags.enabled.delete('feature.docker');
  expect((await diagnostics.ready()).ok).toBe(false);

  flags.enabled.delete('feature.android');
  docker.dockerHealth.mockClear();
  await expect(diagnostics.ready()).resolves.toMatchObject({
    ok: true,
    services: { docker: { ok: false, status: 'disabled' } },
  });
  expect(docker.dockerHealth).not.toHaveBeenCalled();
});

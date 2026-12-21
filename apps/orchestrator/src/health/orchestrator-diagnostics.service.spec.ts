import { OrchestratorDiagnosticsService } from './orchestrator-diagnostics.service';

const healthy = { ok: true, status: 'healthy', message: 'Healthy' } as const;
const disabled = { ok: true, status: 'disabled', message: 'Disabled' } as const;

const setup = () => {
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
  );
  return {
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

  // Full diagnostics wait for Docker without the summary deadline.
  await diagnostics.read(false);
  expect(docker.dockerHealth).toHaveBeenLastCalledWith(undefined);

  jest.advanceTimersByTime(5_001);
  await diagnostics.read(true);
  expect(docker.runtimeSuitabilityHealth).toHaveBeenCalledTimes(3);
});

it('counts runtime and display health only while Android is effective, and the engine only while Docker is provided', async () => {
  const offline = { ok: false, status: 'offline', message: 'Offline' } as const;
  const docker = {
    displaySidecarSummaryHealth: jest.fn().mockResolvedValue(offline),
    dockerHealth: jest.fn().mockResolvedValue(offline),
    runtimeSuitabilityHealth: jest.fn().mockResolvedValue(offline),
    displaySidecarHealth: jest.fn().mockResolvedValue(offline),
  };
  const features = { android: false, docker: false };
  const diagnostics = new OrchestratorDiagnosticsService(
    docker as never,
    { health: jest.fn().mockResolvedValue(healthy) } as never,
    { health: jest.fn().mockResolvedValue(healthy) } as never,
    { subscribeDiagnosticInputs: () => () => undefined } as never,
    undefined,
    {
      isEnabled: () => features.android,
      isInstalled: () => features.docker,
    },
  );

  const reading = await diagnostics.read(false);
  expect(reading.ok).toBe(true);
  expect(reading.services).toMatchObject({ docker: offline, display: offline });

  features.docker = true;
  expect((await diagnostics.read(false)).ok).toBe(false);
  docker.dockerHealth.mockResolvedValue(healthy);
  expect((await diagnostics.read(false)).ok).toBe(true);
  features.android = true;
  expect((await diagnostics.read(false)).ok).toBe(false);
});

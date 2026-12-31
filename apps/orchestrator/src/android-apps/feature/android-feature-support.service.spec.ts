import { it, expect, vi } from 'vitest';
import type { FeatureSupportProbe } from '../../feature-flags/contracts/feature-support-probe';
import { AndroidFeatureSupportService } from './android-feature-support.service';

it.each([
  [
    true,
    'Docker Desktop cannot run devices.',
    'Docker Desktop cannot run devices.',
  ],
  [true, null, ''],
  [false, 'Docker Desktop cannot run devices.', ''],
])('with an engine: %j, notes %j', async (engine, note, message) => {
  const unregister = vi.fn();
  const registerSupportProbe = vi.fn(
    (_probe: FeatureSupportProbe) => unregister,
  );
  const runtimeSuitabilityNote = vi.fn().mockResolvedValue(note);
  const service = new AndroidFeatureSupportService(
    { registerSupportProbe, isInstalled: () => engine } as never,
    { runtimeSuitabilityNote } as never,
  );
  service.onModuleInit();
  const probe = registerSupportProbe.mock.calls[0][0];
  expect(probe.features).toEqual(['feature.android']);
  await expect(probe.probe(new AbortController().signal)).resolves.toEqual({
    status: 'available',
    message,
    ...(message && { warning: true }),
  });
  expect(runtimeSuitabilityNote).toHaveBeenCalledTimes(engine ? 1 : 0);
  service.onModuleDestroy();
  expect(unregister).toHaveBeenCalledTimes(1);
});

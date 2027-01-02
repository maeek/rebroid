import { it, expect, vi } from 'vitest';
import type {
  FeatureSupport,
  FeatureSupportProbe,
} from '../../feature-flags/contracts/feature-support-probe';
import { AndroidFeatureSupportService } from './android-feature-support.service';

const available: FeatureSupport = { status: 'available', message: '' };
const missing: FeatureSupport = { status: 'missing', message: 'No engine.' };
const note = 'Docker Desktop cannot run devices.';

it.each([
  [available, note, { status: 'available', message: note, warning: true }],
  [available, null, available],
  [missing, note, missing],
])('with an engine that is %j, notes %j', async (engine, noted, support) => {
  const unregister = vi.fn();
  const registerSupportProbe = vi.fn(
    (_probe: FeatureSupportProbe) => unregister,
  );
  const runtimeSuitabilityNote = vi.fn().mockResolvedValue(noted);
  const service = new AndroidFeatureSupportService(
    { registerSupportProbe } as never,
    { requirement: () => Promise.resolve(engine) } as never,
    { runtimeSuitabilityNote } as never,
  );
  service.onModuleInit();
  const probe = registerSupportProbe.mock.calls[0][0];
  expect(probe.features).toEqual(['feature.android']);
  await expect(probe.probe(new AbortController().signal)).resolves.toEqual(
    support,
  );
  expect(runtimeSuitabilityNote).toHaveBeenCalledTimes(
    engine === available ? 1 : 0,
  );
  service.onModuleDestroy();
  expect(unregister).toHaveBeenCalledTimes(1);
});

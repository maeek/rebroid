import type { FeatureSupportProbe } from '../../feature-flags/contracts/feature-support-probe';
import { AndroidFeatureSupportService } from './android-feature-support.service';

it.each([
  ['Docker Desktop cannot run devices.', 'Docker Desktop cannot run devices.'],
  [null, ''],
])('keeps Android supported and notes %j', async (note, message) => {
  const unregister = jest.fn();
  const registerSupportProbe = jest.fn(
    (_probe: FeatureSupportProbe) => unregister,
  );
  const service = new AndroidFeatureSupportService(
    { registerSupportProbe } as never,
    { runtimeSuitabilityNote: jest.fn().mockResolvedValue(note) } as never,
  );
  service.onModuleInit();
  const probe = registerSupportProbe.mock.calls[0][0];
  expect(probe.features).toEqual(['feature.android']);
  await expect(probe.probe(new AbortController().signal)).resolves.toEqual({
    status: 'available',
    message,
  });
  service.onModuleDestroy();
  expect(unregister).toHaveBeenCalledTimes(1);
});

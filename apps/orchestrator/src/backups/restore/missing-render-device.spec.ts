import { it, expect, vi } from 'vitest';
import { missingRenderDeviceOf } from './missing-render-device';

const renderDevice = '/dev/dri/renderD129';
const host = { androidRendering: { mode: 'host', renderDevice } };

it.each([
  ['a GPU this server lacks', host, false, renderDevice],
  ['a GPU this server has', host, true, null],
  [
    'software rendering',
    { androidRendering: { mode: 'software', renderDevice: null } },
    false,
    null,
  ],
  ['settings without rendering', {}, false, null],
  ['no settings file', undefined, false, null],
  [
    'a path that is no render device',
    { androidRendering: { mode: 'host', renderDevice: '/etc/passwd' } },
    false,
    null,
  ],
])('with %s', async (_case, settings, present, expected) => {
  const deviceExists = vi.fn().mockResolvedValue(present);
  await expect(missingRenderDeviceOf(settings, deviceExists)).resolves.toBe(
    expected,
  );
});

import { it, expect, vi } from 'vitest';
import { text } from 'node:stream/consumers';
import type { DeviceGuestFilesPort } from '../../../device-runtime/contracts/device-guest-files.port';
import { AndroidKeyboardLayoutService } from './android-keyboard-layout.service';

const system = [
  'type FULL',
  ...[...'ACELNOSXZ'].map(
    (key) => `key ${key} {\n    base: '${key.toLowerCase()}'\n}`,
  ),
  "key GRAVE {\n    shift: '~'\n}",
].join('\n');

function fixture(initialVendor?: string) {
  let vendor = initialVendor;
  const missing = new Error('No such file');
  const readGuestFile = vi.fn(async (_id: string, path: string) => {
    if (path === '/system/usr/keychars/Virtual.kcm') return Buffer.from(system);
    if (path !== '/vendor/usr/keychars/Virtual.kcm')
      throw new Error('Unexpected layout path');
    if (vendor === undefined) throw missing;
    return Buffer.from(vendor);
  });
  const copyStreamIntoGuest = vi.fn<
    (
      ...args: Parameters<DeviceGuestFilesPort['copyStreamIntoGuest']>
    ) => Promise<void>
  >(async (id, stream, directory, name, size) => {
    expect(id).toBe('container');
    expect(`${directory}/${name}`).toBe('/vendor/usr/keychars/Virtual.kcm');
    vendor = await text(stream);
    expect(Buffer.byteLength(vendor)).toBe(size);
  });
  const service = new AndroidKeyboardLayoutService(
    {
      readGuestFile,
      copyStreamIntoGuest,
    } as unknown as DeviceGuestFilesPort,
    { isNotFound: (error: unknown) => error === missing } as never,
  );
  return { service, vendor: () => vendor, copyStreamIntoGuest };
}

it('extends the stock map once and can repair an interrupted overlay before the next start', async () => {
  const clean = fixture();
  await clean.service.prepare('container');
  const layout = clean.vendor()!;
  for (const letter of 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ') {
    expect(layout).toContain(
      `'\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}'`,
    );
  }
  expect(layout).toContain("key GRAVE {\n    shift: '~'\n}");
  await clean.service.prepare('container');
  expect(clean.copyStreamIntoGuest).toHaveBeenCalledTimes(1);

  const interrupted = fixture(layout.slice(0, 100));
  await interrupted.service.prepare('container');
  expect(interrupted.vendor()).toEqual(layout);
});

it('preserves an existing device-specific vendor keyboard', async () => {
  const custom = fixture('# Custom keyboard\ntype FULL');
  await custom.service.prepare('container');
  expect(custom.copyStreamIntoGuest).not.toHaveBeenCalled();
});

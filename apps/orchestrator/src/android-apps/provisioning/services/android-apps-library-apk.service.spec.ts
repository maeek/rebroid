import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { GuestCommandFailedException } from '../../../device-runtime/contracts/device-guest-shell.port';
import { AndroidAppsLibraryApkService } from './android-apps-library-apk.service';

const apk = {
  id: 'apk',
  ownerUserId: 'alice',
  isShared: false,
  filePath: '/apks/shop.apk',
  originalName: 'shop.apk',
};
const app = { containerId: 'device', ownerUserId: 'alice' } as never;
const limits = { timeoutMs: 60_000 };

const open = (fields: Partial<typeof apk> = {}) => {
  const release = vi.fn();
  const copy = vi.fn<(...args: unknown[]) => Promise<void>>(
    async () => undefined,
  );
  const remove = vi.fn<(...args: unknown[]) => Promise<void>>(
    async () => undefined,
  );
  const install = vi.fn(
    async (
      _id: string,
      _command: string[],
      options: { onDispatched?: () => void; guestTimeoutMs?: number },
    ) => {
      options.onDispatched?.();
      return { stdout: 'Success\n', stderr: '', exitCode: 0 };
    },
  );
  const service = new AndroidAppsLibraryApkService(
    {
      withReference: async (
        _id: string,
        work: (one: typeof apk) => unknown,
      ) => {
        try {
          return await work({ ...apk, ...fields });
        } finally {
          release();
        }
      },
    } as never,
    { extractPackageNameFromFile: async () => 'com.example.shop' },
    { copyFileIntoGuest: copy } as never,
    { run: remove, runWithOutput: install } as never,
  );
  return { service, copy, remove, install, release };
};

describe('AndroidAppsLibraryApkService', () => {
  beforeEach(() => vi.spyOn(Logger.prototype, 'warn').mockReturnValue());

  it('copies, installs and removes the copy, and holds the file until then', async () => {
    const world = open();
    await expect(world.service.install(app, 'apk', limits)).resolves.toEqual({
      packageName: 'com.example.shop',
      fileName: 'shop.apk',
    });
    const [, source, folder, name] = world.copy.mock.calls[0];
    expect(source).toBe('/apks/shop.apk');
    expect(world.remove).toHaveBeenCalledWith(
      'device',
      ['rm', '-f', `${String(folder)}/${String(name)}`],
      expect.anything(),
    );
    expect(world.release.mock.invocationCallOrder[0]).toBeGreaterThan(
      world.remove.mock.invocationCallOrder[0],
    );
  });

  it('refuses the APK of another account, but not a shared one', async () => {
    const world = open({ ownerUserId: 'bob' });
    await expect(world.service.install(app, 'apk', limits)).rejects.toThrow(
      'not in the library',
    );
    expect(world.copy).not.toHaveBeenCalled();

    await expect(
      open({ ownerUserId: 'bob', isShared: true }).service.install(
        app,
        'apk',
        limits,
      ),
    ).resolves.toBeDefined();
  });

  it('names what Android said, and removes the copy', async () => {
    const world = open();
    world.install.mockResolvedValue({
      stdout: 'Failure [INSTALL_FAILED_NO_MATCHING_ABIS: lib]',
      stderr: '',
      exitCode: 0,
    });
    await expect(
      world.service.install(app, 'apk', limits),
    ).rejects.toMatchObject({
      outcome: 'failed',
      message:
        'Android did not install the APK (INSTALL_FAILED_NO_MATCHING_ABIS).',
    });
    expect(world.remove).toHaveBeenCalledTimes(1);
  });

  it('says that an installation without an answer may have finished', async () => {
    const world = open();
    world.install.mockRejectedValue(
      new GuestCommandFailedException({
        message: 'timed out',
        command: [],
        exitCode: 124,
        stdout: '',
        stderr: '',
      }),
    );
    await expect(
      world.service.install(app, 'apk', limits),
    ).rejects.toMatchObject({ outcome: 'uncertain', timedOut: true });
    expect(world.install).toHaveBeenCalledTimes(1);
  });

  it('installs nothing once the run was canceled during the copy', async () => {
    const world = open();
    const canceled = new AbortController();
    world.copy.mockImplementation(async () =>
      canceled.abort(new Error('canceled')),
    );
    await expect(
      world.service.install(app, 'apk', {
        ...limits,
        signal: canceled.signal,
      }),
    ).rejects.toThrow('canceled');
    expect(world.install).not.toHaveBeenCalled();
    expect(world.remove).toHaveBeenCalledTimes(1);
  });
});

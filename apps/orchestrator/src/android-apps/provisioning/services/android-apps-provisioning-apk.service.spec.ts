import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GuestCommandFailedException } from '../../../device-runtime/contracts/device-guest-shell.port';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsProvisioningApkService } from './android-apps-provisioning-apk.service';

const listPackages = "pm list packages -3 2>/dev/null | sed 's/^package://'";

describe('AndroidAppsProvisioningApkService', () => {
  const archive = { copyFileIntoGuest: vi.fn() };
  const guest = { run: vi.fn(), runWithOutput: vi.fn() };
  const logs = { append: vi.fn() };
  const writer = { setApkPackageName: vi.fn() };
  const apkMetadata = { extractPackageNameFromFile: vi.fn() };
  const apks = { withReference: vi.fn() };
  const service = new AndroidAppsProvisioningApkService(
    archive as never,
    guest as never,
    logs as never,
    writer as never,
    apkMetadata as never,
    apks as never,
  );
  const app = (patch: Partial<AndroidApplication> = {}) =>
    ({
      id: 'app-1',
      ownerUserId: 'owner',
      containerId: 'container-1',
      uploadedApkId: 'apk-1',
      apkFilePath: '/data/apks/one.apk',
      apkPackageName: null,
      apkOriginalName: 'one.apk',
      ...patch,
    }) as AndroidApplication;
  const apk = {
    ownerUserId: 'owner',
    isShared: false,
    filePath: '/data/apks/one.apk',
  };
  let packages: string[][];

  beforeEach(() => {
    vi.resetAllMocks();
    packages = [['com.existing'], ['com.existing', 'com.new']];
    apks.withReference.mockImplementation(
      (_id: string, operation: (value: typeof apk) => Promise<unknown>) =>
        operation(apk),
    );
    guest.runWithOutput.mockImplementation(
      async (_runtimeId: string, command: string[]) => {
        if (command[2] === listPackages)
          return {
            stdout: (packages.shift() ?? []).join('\n'),
            stderr: '',
            exitCode: 0,
          };
        return { stdout: 'Success', stderr: '', exitCode: 0 };
      },
    );
    apkMetadata.extractPackageNameFromFile.mockReturnValue(null);
  });

  describe('installApk', () => {
    it('requires an attached APK', async () => {
      await expect(
        service.installApk(app({ uploadedApkId: null })),
      ).rejects.toMatchObject({ status: 409 });
      expect(apks.withReference).not.toHaveBeenCalled();
    });

    it.each([
      ['another owner’s private APK', { ...apk, ownerUserId: 'other' }],
      ['a replaced APK file', { ...apk, filePath: '/data/apks/two.apk' }],
    ])('refuses %s while holding the reference', async (_label, reference) => {
      apks.withReference.mockImplementation(
        (_id: string, operation: (value: unknown) => Promise<unknown>) =>
          operation(reference),
      );

      await expect(service.installApk(app())).rejects.toMatchObject({
        status: 409,
      });
      expect(archive.copyFileIntoGuest).not.toHaveBeenCalled();
    });

    it('copies, installs and records the newly installed package', async () => {
      const target = app();

      await service.installApk(target);

      expect(archive.copyFileIntoGuest).toHaveBeenCalledWith(
        'container-1',
        '/data/apks/one.apk',
        '/data/local/tmp',
        'app-1.apk',
      );
      expect(target.apkPackageName).toBe('com.new');
      expect(writer.setApkPackageName).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'app-1' }),
        'com.new',
      );
    });

    it('fails when Android reports no installed package', async () => {
      packages = [
        ['com.a', 'com.b'],
        ['com.a', 'com.b'],
      ];

      await expect(service.installApk(app())).rejects.toMatchObject({
        status: 500,
      });
      expect(writer.setApkPackageName).not.toHaveBeenCalled();
    });

    it('logs the guest output of a failed install', async () => {
      const failure = new GuestCommandFailedException({
        message: 'install failed',
        command: ['sh'],
        exitCode: 1,
        stdout: 'Failure [INSTALL_FAILED_OLDER_SDK]\n',
        stderr: '',
      });
      guest.runWithOutput.mockImplementation(
        async (_runtimeId: string, command: string[]) => {
          if (command[2] === listPackages)
            return { stdout: '', stderr: '', exitCode: 0 };
          if (command[2].includes('pm install')) throw failure;
          return { stdout: '', stderr: '', exitCode: 0 };
        },
      );

      await expect(service.installApk(app())).rejects.toBe(failure);
      expect(logs.append).toHaveBeenCalledWith(
        'app-1',
        'APK install command failed',
        expect.objectContaining({
          stdout: 'Failure [INSTALL_FAILED_OLDER_SDK]',
          exitCode: 1,
        }),
      );
    });
  });

  describe('launchInstalledApk', () => {
    it('skips without a runtime', async () => {
      await service.launchInstalledApk(app({ containerId: null }));
      expect(guest.runWithOutput).not.toHaveBeenCalled();
    });

    it('launches the recorded package', async () => {
      await service.launchInstalledApk(app({ apkPackageName: 'com.new' }));

      expect(writer.setApkPackageName).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'app-1' }),
        'com.new',
      );
      expect(logs.append).toHaveBeenCalledWith(
        'app-1',
        'Installed APK launch command completed',
        expect.objectContaining({ packageName: 'com.new' }),
      );
    });
  });

  describe('isInstalled', () => {
    it('checks the declared package against the guest', async () => {
      apkMetadata.extractPackageNameFromFile.mockReturnValue('com.existing');

      await expect(service.isInstalled(app())).resolves.toBe(true);
    });

    it('is false when the package name is unknown', async () => {
      await expect(service.isInstalled(app())).resolves.toBe(false);
      expect(guest.runWithOutput).not.toHaveBeenCalled();
    });
  });
});

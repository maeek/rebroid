import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { installRefusalReason } from '@rebroid/core/android/device-packages';
import { randomUUID } from 'node:crypto';
import {
  APK_CATALOG,
  availableToApkOwner,
  type ApkCatalogPort,
} from '../../../apk/contracts/apk-catalog.port';
import {
  APK_PACKAGE_INSPECTION,
  type ApkPackageInspectionPort,
} from '../../../apk/contracts/apk-package-inspection.port';
import { getErrorMessage } from '../../../common/error-message';
import { shellQuote } from '../../../common/shell-quote';
import {
  DEVICE_GUEST_FILES,
  type DeviceGuestFilesPort,
} from '../../../device-runtime/contracts/device-guest-files.port';
import {
  DEVICE_GUEST_SHELL,
  GuestCommandFailedException,
  type DeviceGuestShellPort,
} from '../../../device-runtime/contracts/device-guest-shell.port';
import { TargetOperationError } from '../../../workflow-targets/contracts/machine-ports';
import {
  apkInstallUnanswered,
  apkRefused,
} from '../../common/utils/apk-install-failure';
import type {
  AndroidAutomationAdapters,
  AndroidInstalledApk,
  AndroidOperationLimits,
  LibraryApk,
  ManagedAutomationApplication,
} from '../../contracts/android-apps-automation.port';

const stagingFolder = '/data/local/tmp';
const cleanupTimeoutMs = 15_000;
/** What `timeout` in the guest ends with when the time was up. */
const timeoutExitCodes: readonly (number | null)[] = [124, 137];

/**
 * Installs apps from the library on a running device, next to the app that the
 * device was set up with, which stays as it is.
 */
@Injectable()
export class AndroidAppsLibraryApkService implements Pick<
  AndroidAutomationAdapters['apks'],
  'install'
> {
  private readonly logger = new Logger(AndroidAppsLibraryApkService.name);

  constructor(
    @Inject(APK_CATALOG) private readonly apks: ApkCatalogPort,
    @Inject(APK_PACKAGE_INSPECTION)
    private readonly metadata: ApkPackageInspectionPort,
    @Inject(DEVICE_GUEST_FILES) private readonly files: DeviceGuestFilesPort,
    @Inject(DEVICE_GUEST_SHELL) private readonly guest: DeviceGuestShellPort,
  ) {}

  install(
    { ownerUserId, containerId }: ManagedAutomationApplication,
    apk: LibraryApk,
    { timeoutMs, signal, deadline = Infinity }: AndroidOperationLimits,
  ): Promise<AndroidInstalledApk> {
    return this.installWith(apk, ownerUserId, async (filePath) => {
      if (!containerId)
        throw new ConflictException('The device has no container.');
      const ends = Math.min(deadline, Date.now() + timeoutMs);
      const fileName = `rebroid-install-${randomUUID()}.apk`;
      const path = `${stagingFolder}/${fileName}`;
      signal?.throwIfAborted();
      try {
        await this.files.copyFileIntoGuest(
          containerId,
          filePath,
          stagingFolder,
          fileName,
        );
        signal?.throwIfAborted();
        await this.run(containerId, path, ends - Date.now(), signal);
      } finally {
        await this.removeStaged(containerId, path);
      }
    });
  }

  /** Hands an APK that the owner of a device has to what installs it there. */
  async installWith(
    wanted: LibraryApk,
    ownerUserId: string | null,
    install: (filePath: string) => Promise<void>,
  ): Promise<AndroidInstalledApk> {
    const { id: apkId } =
      'id' in wanted
        ? wanted
        : await this.apks.newestOf(wanted.newestOf, ownerUserId);
    // The reference keeps the file from being deleted meanwhile.
    return this.apks.withReference(apkId, async (apk) => {
      if (!availableToApkOwner(apk, ownerUserId))
        throw new ConflictException(
          'The APK is not in the library of the owner of this device.',
        );
      await install(apk.filePath);
      return {
        apkId,
        packageName: await this.packageNameOf(apk.filePath),
        fileName: apk.originalName,
      };
    });
  }

  private async run(
    containerId: string,
    path: string,
    remainingMs: number,
    signal?: AbortSignal,
  ) {
    if (remainingMs <= 0)
      throw new TargetOperationError(
        'Copying the APK to the device took too long, so it was not installed.',
        'failed',
        { timedOut: true },
      );
    let sent = false;
    try {
      const quoted = shellQuote(path);
      const { stdout, stderr } = await this.guest.runWithOutput(
        containerId,
        ['sh', '-c', `chmod 0644 ${quoted} && pm install -r -t -g ${quoted}`],
        {
          guestTimeoutMs: remainingMs,
          signal,
          onDispatched: () => {
            sent = true;
          },
        },
      );
      // Android can report a failure with exit code 0.
      if (!/^Success\b/m.test(stdout))
        throw apkRefused(installRefusalReason(`${stdout}\n${stderr}`));
    } catch (error) {
      if (error instanceof TargetOperationError) throw error;
      if (error instanceof GuestCommandFailedException) {
        const { exitCode, stdout, stderr } = error.details;
        if (!timeoutExitCodes.includes(exitCode))
          throw apkRefused(
            installRefusalReason(`${stdout ?? ''}\n${stderr ?? ''}`),
            error,
          );
      } else if (!sent) throw error;
      throw apkInstallUnanswered(error);
    }
  }

  private async removeStaged(containerId: string, path: string) {
    try {
      await this.guest.run(containerId, ['rm', '-f', path], {
        guestTimeoutMs: cleanupTimeoutMs,
      });
    } catch (error) {
      this.logger.warn(
        `Could not remove a staged APK from container ${containerId.slice(0, 12)}: ${getErrorMessage(error)}`,
      );
    }
  }

  private async packageNameOf(filePath: string) {
    try {
      return (await this.metadata.extractPackageNameFromFile(filePath)) ?? null;
    } catch {
      return null;
    }
  }
}

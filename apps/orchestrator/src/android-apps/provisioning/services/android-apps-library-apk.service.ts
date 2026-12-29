import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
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
import type {
  AndroidAutomationAdapters,
  AndroidInstalledApk,
  AndroidOperationLimits,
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
    app: ManagedAutomationApplication,
    apkId: string,
    { timeoutMs, signal, deadline = Infinity }: AndroidOperationLimits,
  ): Promise<AndroidInstalledApk> {
    // The reference keeps the file from being deleted meanwhile.
    return this.apks.withReference(apkId, async (apk) => {
      const { containerId } = app;
      if (!availableToApkOwner(apk, app.ownerUserId) || !containerId)
        throw new ConflictException(
          'The APK is not in the library of the owner of this device.',
        );
      const ends = Math.min(deadline, Date.now() + timeoutMs);
      const fileName = `rebroid-install-${randomUUID()}.apk`;
      const path = `${stagingFolder}/${fileName}`;
      signal?.throwIfAborted();
      try {
        await this.files.copyFileIntoGuest(
          containerId,
          apk.filePath,
          stagingFolder,
          fileName,
        );
        signal?.throwIfAborted();
        await this.run(containerId, path, ends - Date.now(), signal);
      } finally {
        await this.removeStaged(containerId, path);
      }
      return {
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
      if (!/^Success\b/m.test(stdout)) throw refused(`${stdout}\n${stderr}`);
    } catch (error) {
      if (error instanceof TargetOperationError) throw error;
      if (error instanceof GuestCommandFailedException) {
        const { exitCode, stdout, stderr } = error.details;
        if (!timeoutExitCodes.includes(exitCode))
          throw refused(`${stdout ?? ''}\n${stderr ?? ''}`, error);
      } else if (!sent) throw error;
      throw new TargetOperationError(
        'The installation may have finished: Android did not answer in time. Rebroid does not repeat it.',
        'uncertain',
        { cause: error, timedOut: true },
      );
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

/** Android names the reason in capitals, such as INSTALL_FAILED_NO_MATCHING_ABIS. */
const refused = (output: string, cause?: unknown) => {
  const reason = /\b(INSTALL_[A-Z_]+)\b/.exec(output)?.[1];
  return new TargetOperationError(
    `Android did not install the APK${reason ? ` (${reason})` : ''}.`,
    'failed',
    { cause },
  );
};

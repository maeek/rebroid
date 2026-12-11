import { PayloadTooLargeException } from '@nestjs/common';
import {
  GuestFileReadLimitError,
  type DeviceGuestFilesPort,
} from '../../../device-runtime/contracts/device-guest-files.port';

// The download DTO embeds base64 and is buffered by both services.
export const maximumRuntimeDownloadBytes = 25 * 1024 * 1024;

export const runtimeDownloadTooLarge = () =>
  new PayloadTooLargeException('File downloads are limited to 25 MiB.');

export const readRuntimeDownload = async (
  guestFiles: DeviceGuestFilesPort,
  runtimeId: string,
  path: string,
) => {
  try {
    return await guestFiles.readGuestFile(runtimeId, path, {
      maximumBytes: maximumRuntimeDownloadBytes,
    });
  } catch (error) {
    if (error instanceof GuestFileReadLimitError) {
      throw runtimeDownloadTooLarge();
    }
    throw error;
  }
};

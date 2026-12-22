import { PayloadTooLargeException } from '@nestjs/common';
import {
  GuestFileReadLimitError,
  type DeviceGuestFilesPort,
} from '../../../device-runtime/contracts/device-guest-files.port';

// The download DTO embeds base64 and is buffered by both services.
const maximumRuntimeDownloadBytes = 25 * 1024 * 1024;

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
      throw new PayloadTooLargeException(
        'File downloads are limited to 25 MiB.',
      );
    }
    throw error;
  }
};

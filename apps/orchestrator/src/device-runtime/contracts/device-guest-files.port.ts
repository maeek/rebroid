import type { Readable } from 'node:stream';

export const DEVICE_GUEST_FILES = Symbol('DEVICE_GUEST_FILES');

/** A guest file was larger than the caller allowed. */
export class GuestFileReadLimitError extends Error {
  constructor(readonly maximumBytes: number) {
    super(`Guest file exceeds ${maximumBytes} bytes.`);
    this.name = 'GuestFileReadLimitError';
  }
}

/**
 * Copies files into and out of the Android guest of a device runtime. The
 * runtime ID is the one stored for the device.
 */
export interface DeviceGuestFilesPort {
  copyFileIntoGuest(
    runtimeId: string,
    sourcePath: string,
    targetDirectory: string,
    targetFileName?: string,
  ): Promise<void>;
  copyStreamIntoGuest(
    runtimeId: string,
    content: Readable,
    targetDirectory: string,
    targetFileName: string,
    size?: number,
  ): Promise<void>;
  /** Rejects with `GuestFileReadLimitError` past `maximumBytes`. */
  readGuestFile(
    runtimeId: string,
    guestPath: string,
    options?: { maximumBytes?: number },
  ): Promise<Buffer>;
}

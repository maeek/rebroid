import type { StorageSettings } from '@rebroid/core/contracts/storage';

export const HOST_DISK = Symbol('HOST_DISK');

export interface HostDiskPort {
  /**
   * Refuses new work with `host_disk_low` while the server's disk has less free
   * space than the minimum. Ask before anything is written, and never for work
   * that frees space or protects data. `writesTo` names the directory the work
   * fills where that may be on another disk, which is then not refused.
   */
  assertRoom(options?: { writesTo?: string }): Promise<void>;
}

export const HOST_DISK_SETTINGS = Symbol('HOST_DISK_SETTINGS');

/** The free space that new work must leave, for the page that shows and changes it. */
export interface HostDiskSettingsPort {
  current(): StorageSettings;
  save(settings: StorageSettings): Promise<void>;
  /** In bytes, for a disk of this size. */
  minimumFor(totalBytes: number): number;
}

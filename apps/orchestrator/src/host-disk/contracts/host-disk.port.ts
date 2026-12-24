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

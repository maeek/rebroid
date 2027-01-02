export const OWNER_OPEN_DEVICE_LIMIT = Symbol('OWNER_OPEN_DEVICE_LIMIT');

/**
 * Resolves an owner's open-device limit when the orchestrator starts a device
 * or a virtual machine on its own. One limit counts devices and machines alike.
 */
export interface OwnerOpenDeviceLimitPort {
  /** The limit, or undefined when the owner has none. Throws when it cannot be resolved. */
  openDeviceLimit(ownerUserId: string | null): Promise<number | undefined>;
  /** The ids of the owner's groups, which decide where its machines may run. Throws when they cannot be resolved. */
  groupsOf(ownerUserId: string): Promise<string[]>;
}

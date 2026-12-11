export const DEVICE_RUNTIME_LOOKUP = Symbol('DEVICE_RUNTIME_LOOKUP');

/** Finds a device's runtime when its runtime id was not recorded. */
export interface DeviceRuntimeLookupPort {
  /**
   * Resolves the runtime id for the device's stored runtime name, or `null`
   * when no runtime has that name. Rejects when the named runtime does not
   * belong to the device.
   */
  findRuntimeId(
    runtimeName: string,
    applicationId: string,
  ): Promise<string | null>;
}

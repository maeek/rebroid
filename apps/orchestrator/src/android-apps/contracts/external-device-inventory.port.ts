export const EXTERNAL_DEVICE_INVENTORY = Symbol('EXTERNAL_DEVICE_INVENTORY');

/** Every registered external device, for restore previews and the setup-screen check. */
export interface ExternalDeviceInventoryPort {
  listExternalDevices(): Promise<Array<{ id: string; name: string }>>;
}

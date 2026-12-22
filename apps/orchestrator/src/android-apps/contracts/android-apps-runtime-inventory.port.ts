export const ANDROID_APPS_RUNTIME_INVENTORY = Symbol(
  'ANDROID_APPS_RUNTIME_INVENTORY',
);

export interface AndroidAppsRuntimeInventoryPort {
  findExistingIds(applicationIds: string[]): Promise<ReadonlySet<string>>;
}

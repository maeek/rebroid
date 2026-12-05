// Both navigation prototypes keep the existing resource URLs and permission checks.
export const unifiedDeviceNavigation = process.env.NEXT_PUBLIC_DEVICE_NAVIGATION === 'unified'
export const inventoryLabels = {
  managed: unifiedDeviceNavigation ? 'Virtual devices' : 'Managed apps',
  external: 'External devices',
  managedItem: unifiedDeviceNavigation ? 'virtual device' : 'managed app',
  managedLink: unifiedDeviceNavigation ? 'Managed' : 'Browse managed apps',
  externalLink: unifiedDeviceNavigation ? 'External' : 'Browse external devices',
  mobileManaged: unifiedDeviceNavigation ? 'Devices' : 'Managed apps',
  create: unifiedDeviceNavigation ? 'Create virtual device' : 'Create managed app',
  enroll: unifiedDeviceNavigation ? 'Connect existing device' : 'Register device',
  fromApk: unifiedDeviceNavigation ? 'Create device with this APK' : 'Create managed app with this APK'
}

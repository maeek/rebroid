/** The one way to add a device this account may use: both kinds open the chooser, otherwise the allowed kind. */
export function addDeviceAction(canCreate: boolean, canEnroll: boolean) {
  if (canCreate && canEnroll) return { label: 'Add device', href: '/devices/new' }
  if (canCreate) return { label: 'Create virtual device', href: '/devices/new?kind=managed' }
  if (canEnroll) return { label: 'Connect existing device', href: '/devices/new?kind=external' }
  return null
}

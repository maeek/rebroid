import { externalDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import { externalDeviceHref, externalDeviceViewerHref } from '@/shared/model/applications/external-device-links'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { InventoryModel } from '@/shared/model/machines/machine-inventory'

/** What the list asks of an external device. */
export const externalDeviceModel: InventoryModel<ExternalDevice> = {
  href: device => externalDeviceHref(device.id),
  running: device => device.connection.state === 'ready',
  matchesStatus: ({ connection: { state } }, status) => {
    if (status === 'working') return state === 'connecting'
    if (status === 'disconnected') return state === 'disconnected' || state === 'offline'
    if (status === 'verification') return state.startsWith('awaiting_')
    return state === status
  },
  matchesSearch: (device, search) => [device.name, device.id].some(value => value.toLocaleLowerCase().includes(search)),
  artwork: () => externalDeviceSearchArtwork,
  keywords: () => []
}

/** An external device's primary action; the page labels it as `machines.action.<action>`. */
export function externalDeviceAction(
  device: ExternalDevice,
  access: { userId: string; canEnroll: boolean; canConnect: boolean; externalEnabled: boolean }
) {
  const detail = { action: 'details' as const, href: externalDeviceModel.href(device) }
  if (device.ownerUserId !== access.userId || !access.externalEnabled) return detail
  const { state, attachmentId, attemptId } = device.connection
  if (state === 'ready' && attachmentId && access.canConnect)
    return { action: 'openLiveScreen' as const, href: externalDeviceViewerHref(device.id, attachmentId) }
  if (state === 'awaiting_verification' && attemptId && access.canEnroll)
    return { action: 'verify' as const, href: externalDeviceHref(device.id, 'connection') }
  if ((state === 'offline' || state === 'disconnected') && access.canConnect)
    return { action: 'reconnect' as const, href: externalDeviceHref(device.id, 'connection') }
  return detail
}

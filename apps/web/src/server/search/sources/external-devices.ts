import 'server-only'
import { loadExternalDeviceInventory } from '@/server/orchestrator/external-devices/operations'
import { readWhileOn } from '@/server/orchestrator/features'
import { externalDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import type { WorkspaceSearchSource } from '../source'

export const externalDevicesSource: WorkspaceSearchSource = {
  area: 'Devices',
  allowed: () => true,
  read: async (_user, text) => {
    const devices = await readWhileOn(
      'feature.external-devices',
      async () => (await loadExternalDeviceInventory('api')).devices,
      []
    )
    return devices.map(device => {
      const state = device.connection.state
      return {
        area: 'Devices',
        id: device.id,
        title: device.name,
        href: externalDeviceHref(device.id),
        artwork: externalDeviceSearchArtwork,
        detail: text.t('externalDetail', {
          status: text.externalState.has(state) ? text.externalState(state) : state
        })
      }
    })
  }
}

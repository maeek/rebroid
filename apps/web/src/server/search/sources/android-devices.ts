import 'server-only'
import { listApplicationGallery } from '@/server/orchestrator/applications/application-gallery-query'
import { readWhileOn } from '@/server/orchestrator/features'
import { managedDeviceSearchArtwork } from '@/shared/contracts/workspace-search'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { getAppStatusKey } from '@/shared/model/applications/app-status-label'
import type { SearchText, WorkspaceSearchSource } from '../source'
import type { AndroidApplicationLifecycleStage, AndroidApplicationStatus } from '@/shared/contracts/application'

const appStateLabel = (text: SearchText, status: AndroidApplicationStatus, stage: AndroidApplicationLifecycleStage) => {
  const key = getAppStatusKey(status, stage) as Parameters<SearchText['appState']>[0]
  return text.appState.has(key) ? text.appState(key) : key
}

export const androidDevicesSource: WorkspaceSearchSource = {
  area: 'Devices',
  allowed: () => true,
  read: async (user, text) => {
    const devices = await readWhileOn('feature.android', () => listApplicationGallery(user), [])
    return devices.map(device => ({
      area: 'Devices',
      id: device.id,
      artwork: managedDeviceSearchArtwork(`/api/device-icons/${encodeURIComponent(device.id)}`),
      title: device.name,
      href: appResourceHref(device.id),
      detail: text.t('managedDetail', { status: appStateLabel(text, device.status, device.lifecycleStage) }),
      fields: [
        [text.t('fields.apk'), device.apkLabel],
        [text.t('fields.package'), device.apkPackageName],
        [text.t('fields.owner'), device.ownerDisplayName]
      ]
    }))
  }
}

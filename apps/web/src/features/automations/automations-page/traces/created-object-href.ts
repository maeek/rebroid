import { targetOfRef } from '@rebroid/core/automation/management/ref'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { remoteDesktopHref } from '@/shared/model/machines/remote-desktop'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import type { CreatedInRun } from '@rebroid/core/contracts/automation-runs'
import type { Route } from 'next'

const ownPages: Partial<Record<CreatedInRun['kind'], (id: string, hostId: string) => Route>> = {
  'android-device': id => appResourceHref(id),
  'connected-phone': id => externalDeviceHref(id),
  'virtual-machine': (id, hostId) => virtualMachineHref(hostId, id),
  'container-workspace': id => containerWorkspaceHref(id),
  'remote-desktop': id => remoteDesktopHref(id),
  container: (id, hostId) => containerResourceHref({ hostId: hostId || localDockerHostId, id }),
  'vm-template': id => pagePath('/admin/virtual-machines/templates/[id]', { id }),
  'workspace-template': id => pagePath('/admin/workspaces/templates/[id]', { id }),
  'host-network': (id, hostId) =>
    pagePath('/admin/virtual-machines/networks/[hostId]/[networkUuid]', { hostId, networkUuid: id }),
  'storage-pool': (id, hostId) =>
    pagePath('/admin/virtual-machines/storage-pools/[hostId]/[poolUuid]', { hostId, poolUuid: id }),
  user: id => pagePath('/admin/security/users/[id]', { id }),
  group: id => pagePath('/admin/security/groups/[id]', { id }),
  zone: id => pagePath('/admin/hosts/zones/[zoneId]', { zoneId: id }),
  // These have no page of their own, so the link opens their list.
  'image-registry': () => pagePath('/admin/workspaces/registries'),
  'storage-volume': () => pagePath('/admin/virtual-machines/storage-pools'),
  schedule: () => pagePath('/automations/schedules'),
  'maintenance-task': () => pagePath('/admin/system/maintenance-tasks'),
  backup: () => pagePath('/admin/system/backups'),
  'alert-destination': () => pagePath('/admin/system/alerts/destinations'),
  'egress-gateway': () => pagePath('/admin/networking/egress-gateways')
}

const addressOf = ({ kind, ref }: CreatedInRun) => {
  const target = targetOfRef(kind, ref)
  if (target?.kind === 'virtual-machine') return { id: target.uuid, hostId: target.hostId }
  if (target?.kind === 'container') return { id: target.name, hostId: target.hostId ?? '' }
  if (target) return { id: target.id, hostId: '' }
  return 'id' in ref ? { id: ref.id ?? '', hostId: 'hostId' in ref ? (ref.hostId ?? '') : '' } : { id: '', hostId: '' }
}

/** What people call it, and the page that shows it. A shortcut has none. */
export const createdObject = (created: CreatedInRun) => {
  const { id, hostId } = addressOf(created)
  return { name: created.ref.label ?? id, href: ownPages[created.kind]?.(id, hostId) }
}

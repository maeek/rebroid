import { IconLayoutGrid, IconLoader, IconSend, IconTools } from '@tabler/icons-react'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { NavigationIcon } from '@/shared/navigation/area'
import type { ManagedKind } from '@rebroid/core/automation/management/action'

/** The icon of each kind of object that a step can name, the same as on its own page. */
export const managedKindIcons: Readonly<Record<ManagedKind, NavigationIcon>> = {
  'android-device': resourceIcons.androidDevice,
  'connected-phone': resourceIcons.externalDevice,
  'virtual-machine': resourceIcons.virtualMachine,
  'container-workspace': resourceIcons.workspace,
  'vm-template': resourceIcons.machineTemplate,
  'workspace-template': resourceIcons.machineTemplate,
  'image-registry': resourceIcons.imageRegistry,
  container: resourceIcons.container,
  image: resourceIcons.image,
  network: resourceIcons.network,
  volume: resourceIcons.volume,
  host: resourceIcons.host,
  'host-network': resourceIcons.network,
  'storage-pool': resourceIcons.storagePool,
  'storage-volume': resourceIcons.volume,
  'guest-tools': IconTools,
  apk: resourceIcons.apk,
  'egress-gateway': resourceIcons.egressGateway,
  'remote-desktop': resourceIcons.virtualMachine,
  workflow: resourceIcons.workflow,
  schedule: resourceIcons.schedule,
  webhook: resourceIcons.webhook,
  shortcut: IconLayoutGrid,
  user: resourceIcons.user,
  group: resourceIcons.group,
  zone: resourceIcons.zone,
  backup: resourceIcons.backup,
  'maintenance-task': resourceIcons.maintenanceTask,
  'alert-destination': IconSend,
  'ai-provider': resourceIcons.aiProvider,
  job: IconLoader
}

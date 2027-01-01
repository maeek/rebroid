import { isManagementStep } from '@rebroid/core/automation/management/action'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { IconActivity, IconHistory, IconRefresh, IconSettings } from '@tabler/icons-react'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { managedKindIcons } from '@/shared/ui/resource-picker/managed-kind-icons'
import type { NavigationIcon } from '@/shared/navigation/area'

/** What the steps of each group of actions are about, by the word after `rebroid.`. */
const objectIcons: Readonly<Partial<Record<string, NavigationIcon>>> = {
  android: managedKindIcons['android-device'],
  phone: managedKindIcons['connected-phone'],
  apk: managedKindIcons.apk,
  vm: managedKindIcons['virtual-machine'],
  workspace: managedKindIcons['container-workspace'],
  remote: managedKindIcons['remote-desktop'],
  docker: managedKindIcons.container,
  host: managedKindIcons.host,
  hostNetwork: managedKindIcons['host-network'],
  storagePool: managedKindIcons['storage-pool'],
  storageVolume: managedKindIcons['storage-volume'],
  guestTools: managedKindIcons['guest-tools'],
  workflow: managedKindIcons.workflow,
  schedule: managedKindIcons.schedule,
  webhook: managedKindIcons.webhook,
  shortcut: managedKindIcons.shortcut,
  user: managedKindIcons.user,
  group: managedKindIcons.group,
  backup: managedKindIcons.backup,
  maintenance: managedKindIcons['maintenance-task'],
  alertDestination: managedKindIcons['alert-destination'],
  notification: managedKindIcons['alert-destination'],
  job: managedKindIcons.job,
  egressGateway: managedKindIcons['egress-gateway'],
  imageBuild: managedKindIcons.image,
  alert: resourceIcons.alert,
  audit: IconHistory,
  release: IconRefresh,
  platform: IconSettings
}

/** One group of actions is about several kinds of Docker object, which the verb names. */
const dockerIcons = [
  ['Image', managedKindIcons.image],
  ['Network', managedKindIcons.network],
  ['Volume', managedKindIcons.volume],
  ['Hosts', managedKindIcons.host],
  ['Engine', managedKindIcons.host]
] as const

export const managementStepIcon = (uses: string): NavigationIcon | undefined => {
  if (uses === workflowRunUses) return managedKindIcons.workflow
  if (!isManagementStep(uses)) return undefined
  const [, object = '', verb = ''] = uses.split('.')
  const named = object === 'docker' ? dockerIcons.find(([word]) => verb.includes(word)) : undefined
  return named?.[1] ?? objectIcons[object] ?? IconActivity
}

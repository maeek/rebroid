import { IconDevicesPc, IconHandClick, IconSend, IconSettings, IconTerminal2 } from '@tabler/icons-react'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { AssistantAreaId } from '@/shared/model/settings/assistant-rules'
import type { NavigationIcon } from '@/shared/navigation/area'

/** An area of rules on a page. Shell commands are one too, although their rule is a list and not a switch for each action. */
export type PageAreaId = AssistantAreaId | 'shell'

export const areaIcons: Record<PageAreaId, NavigationIcon> = {
  screen: IconHandClick,
  android: resourceIcons.androidDevice,
  phones: resourceIcons.externalDevice,
  vm: resourceIcons.virtualMachine,
  workspace: resourceIcons.workspace,
  remote: IconDevicesPc,
  apk: resourceIcons.apk,
  workflow: resourceIcons.workflow,
  notification: IconSend,
  ai: resourceIcons.aiProvider,
  shell: IconTerminal2,
  docker: resourceIcons.container,
  host: resourceIcons.host,
  admin: IconSettings
}

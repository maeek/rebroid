import { IconDevicesPc, IconHandClick, IconSettings, IconTerminal2 } from '@tabler/icons-react'
import { shellRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { assistantAreas, type AssistantArea, type AssistantAreaId } from '@/shared/model/settings/assistant-rules'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { AccessMark } from './access-strip'
import type { NavigationIcon } from '@/shared/navigation/area'

/** What the page edits and saves together. The command lists save by themselves. */
export type AssistantDraft = Pick<AccessRules, 'assistantRules' | 'shell'>

/** An area of the page. Shell commands are one too, although their rule is a list and not a switch for each action. */
export type PageAreaId = AssistantAreaId | 'shell'
export type PageArea = { id: 'shell' } | AssistantArea

/** Shell commands stand after the other things that assistants do on machines, before what belongs to the server. */
export const pageAreas: readonly PageArea[] = assistantAreas.flatMap((area): PageArea[] =>
  area.id === 'docker' ? [{ id: 'shell' }, area] : [area]
)

export const isShellArea = (area: PageArea): area is { id: 'shell' } => area.id === 'shell'

export const areaIcons: Record<PageAreaId, NavigationIcon> = {
  screen: IconHandClick,
  android: resourceIcons.androidDevice,
  phones: resourceIcons.externalDevice,
  vm: resourceIcons.virtualMachine,
  workspace: resourceIcons.workspace,
  remote: IconDevicesPc,
  apk: resourceIcons.apk,
  workflow: resourceIcons.workflow,
  ai: resourceIcons.aiProvider,
  shell: IconTerminal2,
  docker: resourceIcons.container,
  host: resourceIcons.host,
  admin: IconSettings
}

/** Two marks for shell commands: the listed ones, and all others. */
export const shellMarks = (shell: AccessRules['shell'], works = true): AccessMark[] =>
  shellRules.slice(1).map(rule => {
    if (shellRules.indexOf(shell) < shellRules.indexOf(rule)) return 'off'
    return works ? 'works' : 'held'
  })

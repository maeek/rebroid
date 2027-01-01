import { IconDevicesPc, IconHandClick, IconSettings, IconTerminal2 } from '@tabler/icons-react'
import { shellRules, type AccessRules } from '@/shared/model/settings/access-rules'
import {
  assistantAreas,
  assistantLevelsOf,
  withAssistantLevel,
  type AssistantArea,
  type AssistantAreaId,
  type AssistantLevel,
  type AssistantRules
} from '@/shared/model/settings/assistant-rules'
import { withinLimits, type OwnAssistantLimits } from '@/shared/model/settings/own-assistant-limits'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import type { AccessMark } from './access-strip'
import type { NavigationIcon } from '@/shared/navigation/area'

/** What the page edits and saves together. The command lists save by themselves. */
export type AssistantDraft = OwnAssistantLimits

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

/**
 * What of a draft holds. The own limits of a person have bounds, the rules of the administrator, and keep what these
 * turn off. The rules of the administrator have none.
 */
export const effectiveDraft = (draft: AssistantDraft, bounds: AssistantDraft | undefined): AssistantDraft =>
  bounds ? withinLimits(bounds, draft) : draft

const sameIn = (area: AssistantArea, one: AssistantRules, other: AssistantRules) =>
  area.rules.every(({ id }) => one[id] === other[id])

/** The level of an area as it holds, and its levels. One that the bounds leave nothing of its own is blocked. */
export const levelsWithin = (area: AssistantArea, draft: AssistantDraft, bounds: AssistantDraft | undefined) => {
  const levels = assistantLevelsOf(area)
  const at = (level: AssistantLevel) =>
    effectiveDraft({ ...draft, assistantRules: withAssistantLevel(area, draft.assistantRules, level) }, bounds)
      .assistantRules
  const { assistantRules } = effectiveDraft(draft, bounds)
  return {
    level: levels.find(level => sameIn(area, at(level), assistantRules)) ?? ('custom' as const),
    levels: levels.map((level, index) => ({
      level,
      blocked: bounds !== undefined && index > 0 && sameIn(area, at(level), at(levels[index - 1]))
    }))
  }
}

/**
 * A change of an area back to what holds already is none. Without this, what the bounds turn off would count as changed
 * where nobody can see it.
 */
export const settledRules = (
  area: AssistantArea,
  next: AssistantRules,
  saved: AssistantDraft,
  bounds: AssistantDraft | undefined
): AssistantRules => {
  const holds = effectiveDraft({ ...saved, assistantRules: next }, bounds).assistantRules
  if (!sameIn(area, holds, effectiveDraft(saved, bounds).assistantRules)) return next
  return { ...next, ...Object.fromEntries(area.rules.map(({ id }) => [id, saved.assistantRules[id]])) }
}

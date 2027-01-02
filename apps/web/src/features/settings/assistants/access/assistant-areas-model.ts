import { shellRules, type AccessRules } from '@/shared/model/settings/access-rules'
import { withinAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import { accessOfAccount, type AssistantAccount } from '@/shared/model/settings/assistant-account'
import {
  assistantAreas,
  assistantLevelsOf,
  withAssistantLevel,
  type AssistantArea,
  type AssistantLevel,
  type AssistantRules
} from '@/shared/model/settings/assistant-rules'
import type { AccessMark } from '@/shared/ui/rule-areas/access-strip'

/** What one assistant of a person can be given at most, and what sets that: the administrator and the account. */
export type Bounds = { most: AssistantAccess; administrator: AssistantAccess; account: AssistantAccount }

export const boundsOf = (administrator: AssistantAccess, account: AssistantAccount): Bounds => ({
  most: withinAccess(
    { assistantRules: administrator.assistantRules, shell: administrator.shell },
    accessOfAccount(account)
  ),
  administrator,
  account
})

export type PageArea = { id: 'shell' } | AssistantArea

/** Shell commands stand after the other things that assistants do on machines, before what belongs to the server. */
export const pageAreas: readonly PageArea[] = assistantAreas.flatMap((area): PageArea[] =>
  area.id === 'docker' ? [{ id: 'shell' }, area] : [area]
)

export const isShellArea = (area: PageArea): area is { id: 'shell' } => area.id === 'shell'

/** Two marks for shell commands: the listed ones, and all others. */
export const shellMarks = (shell: AccessRules['shell']): AccessMark[] =>
  shellRules.slice(1).map(rule => (shellRules.indexOf(shell) < shellRules.indexOf(rule) ? 'off' : 'works'))

/** What of a draft holds. It keeps what the bounds turn off. The limit for all assistants has no bounds. */
export const effectiveDraft = (draft: AssistantAccess, bounds: Bounds | undefined): AssistantAccess =>
  bounds ? withinAccess(bounds.most, draft) : draft

const sameIn = (area: AssistantArea, one: AssistantRules, other: AssistantRules) =>
  area.rules.every(({ id }) => one[id] === other[id])

/** The level of an area as it holds, and its levels. One that the bounds leave nothing of its own is blocked. */
export const levelsWithin = (area: AssistantArea, draft: AssistantAccess, bounds: Bounds | undefined) => {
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
  saved: AssistantAccess,
  bounds: Bounds | undefined
): AssistantRules => {
  const holds = effectiveDraft({ ...saved, assistantRules: next }, bounds).assistantRules
  if (!sameIn(area, holds, effectiveDraft(saved, bounds).assistantRules)) return next
  return { ...next, ...Object.fromEntries(area.rules.map(({ id }) => [id, saved.assistantRules[id]])) }
}

import { countFieldChanges } from '@/components/ui/field-changes'
import { effectiveDraft, type Bounds } from './assistant-areas-model'
import type { AccessRules } from '@/shared/model/settings/access-rules'
import type { AssistantAccess } from '@/shared/model/settings/assistant-access'
import type { AssistantRules } from '@/shared/model/settings/assistant-rules'

/** Each rule is a field of its own, so that it counts as one change and follows what somebody else saves. */
export type AccessFields = AssistantRules & Pick<AccessRules, 'shell'>

export const toFields = ({ assistantRules, shell }: AssistantAccess): AccessFields => ({ ...assistantRules, shell })
export const toAccess = ({ shell, ...assistantRules }: AccessFields): AssistantAccess => ({ assistantRules, shell })

/** Only what was edited, because another person or page may have saved the rest since this one was opened. */
export const editsOf = (fields: AccessFields, saved: AssistantAccess) => {
  const before = toFields(saved)
  const edited = Object.entries(fields).filter(([key, value]) => value !== before[key as keyof AccessFields])
  const { shell, ...assistantRules } = Object.fromEntries(edited) as Partial<AccessFields>
  return { assistantRules, ...(shell && { shell }) }
}

/**
 * The changes that show. Those of what cannot be allowed do not, and count together as one where nothing else changed,
 * so that they can be saved.
 */
export const countShownChanges = (fields: AccessFields, saved: AssistantAccess, bounds: Bounds) => {
  const shown = countFieldChanges(
    toFields(effectiveDraft(toAccess(fields), bounds)),
    toFields(effectiveDraft(saved, bounds))
  )
  return shown || Math.min(countFieldChanges(fields, toFields(saved)), 1)
}

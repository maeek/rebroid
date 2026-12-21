import type { UsageSetupOption, UsageSetupOptionId } from '@/shared/contracts/feature-flags'

export type UsageSelection = {
  selected: readonly UsageSetupOptionId[]
  /** Options cleared because an option they need was cleared, keyed by the option that was cleared. */
  clearedBy: Partial<Record<UsageSetupOptionId, UsageSetupOptionId>>
}

/** Available options that are on now start selected, so Continue keeps the current defaults. */
export const initialUsageSelection = (options: readonly UsageSetupOption[]): UsageSelection => ({
  selected: options.filter(option => option.selectable && option.selected).map(option => option.id),
  clearedBy: {}
})

const withRequirements = (
  options: readonly UsageSetupOption[],
  id: UsageSetupOptionId,
  into: Set<UsageSetupOptionId>
) => {
  if (into.has(id)) return
  into.add(id)
  for (const required of options.find(option => option.id === id)?.requires ?? [])
    withRequirements(options, required, into)
}

/**
 * Selecting an option selects what it needs: Android selects Docker. Clearing an option clears what needs it, and
 * remembers why, so the tile can say so: clearing Docker clears Android.
 */
export const toggleUsageOption = (
  options: readonly UsageSetupOption[],
  selection: UsageSelection,
  id: UsageSetupOptionId
): UsageSelection => {
  if (!selection.selected.includes(id)) {
    const selected = new Set(selection.selected)
    withRequirements(options, id, selected)
    const clearedBy = { ...selection.clearedBy }
    for (const option of selected) delete clearedBy[option]
    return { selected: options.map(option => option.id).filter(option => selected.has(option)), clearedBy }
  }

  const clearedBy = { ...selection.clearedBy }
  const remaining = new Set(selection.selected)
  remaining.delete(id)
  delete clearedBy[id]
  let changed = true
  while (changed) {
    changed = false
    for (const option of options) {
      const missing = option.requires.find(required => !remaining.has(required))
      if (remaining.has(option.id) && missing) {
        remaining.delete(option.id)
        clearedBy[option.id] = missing
        changed = true
      }
    }
  }
  return { selected: selection.selected.filter(option => remaining.has(option)), clearedBy }
}

/** After a fresh support check, options that can no longer be selected drop out of the selection. */
export const reconcileUsageSelection = (
  options: readonly UsageSetupOption[],
  selection: UsageSelection
): UsageSelection => {
  const selectable = new Set(options.filter(option => option.selectable).map(option => option.id))
  let next: UsageSelection = selection
  for (const id of selection.selected) {
    if (!selectable.has(id) && next.selected.includes(id)) next = toggleUsageOption(options, next, id)
  }
  return next
}

import type { ApkBlockScope, ApkLibraryAction, ApkLibraryEntry } from '@/shared/contracts/apk-library'

export const statusFilters = ['all', 'ready', 'blocked'] as const
export const usageFilters = ['all', 'unused', 'used'] as const
type StatusFilter = (typeof statusFilters)[number]
type UsageFilter = (typeof usageFilters)[number]

/** Why an entry is left out of an action. Labels are `applications.apks.exclusion.<id>`. */
export type ActionExclusion =
  | { id: 'fileRemoved' }
  | { id: 'inUse'; apps: string[] }
  | { id: 'noScopeValue' }
  | { id: 'alreadyBlocked' }
  | { id: 'notBlocked' }

export const blockRuleValue = (entry: ApkLibraryEntry, scope: ApkBlockScope) =>
  scope === 'sha256' ? entry.sha256 : entry.packageName

export const entryLabel = (entry: ApkLibraryEntry) => {
  if (!entry.sha256 && entry.packageName) return entry.packageName
  return entry.displayName ?? entry.originalName
}

export const filterLibraryEntries = (
  entries: ApkLibraryEntry[],
  query: string,
  status: StatusFilter,
  usage: UsageFilter
) => {
  const search = query.trim().toLowerCase()
  return entries.filter(entry => {
    if (status !== 'all' && (entry.rules.length ? 'blocked' : 'ready') !== status) return false
    if (usage !== 'all' && (entry.sizeBytes === null || (entry.apps.length ? 'used' : 'unused') !== usage)) return false
    return (
      !search ||
      [entry.displayName, entry.originalName, entry.packageName, entry.sha256].some(value =>
        value?.toLowerCase().includes(search)
      )
    )
  })
}

export const getActionExclusion = (
  entry: ApkLibraryEntry,
  action: ApkLibraryAction,
  scope: ApkBlockScope
): ActionExclusion | null => {
  if (action === 'delete') {
    if (entry.sizeBytes === null) return { id: 'fileRemoved' }
    if (entry.apps.length) return { id: 'inUse', apps: entry.apps.map(app => app.name) }
    return null
  }
  if (action === 'block' && entry.sizeBytes === null) return { id: 'fileRemoved' }
  if (!blockRuleValue(entry, scope)) return { id: 'noScopeValue' }
  const hasRule = entry.rules.some(rule => rule.scope === scope)
  if (action === 'block' && hasRule) return { id: 'alreadyBlocked' }
  if (action === 'unblock' && !hasRule) return { id: 'notBlocked' }
  return null
}

export const availableBlockScopes = (entries: ApkLibraryEntry[], action: 'block' | 'unblock'): ApkBlockScope[] =>
  (['sha256', 'package'] as const).filter(scope => entries.some(entry => !getActionExclusion(entry, action, scope)))

/** What an account may do with one entry. A file that is in use keeps its Delete, with the reason why it is off. */
export const entryActions = (
  entry: ApkLibraryEntry,
  { canBlock, canDelete }: { canBlock: boolean; canDelete: boolean }
) => {
  const deleteExclusion = getActionExclusion(entry, 'delete', 'sha256')
  const offered = {
    block: canBlock && availableBlockScopes([entry], 'block').length > 0,
    unblock: canBlock && entry.rules.length > 0,
    delete: canDelete && deleteExclusion?.id !== 'fileRemoved'
  }
  return { ...offered, deleteExclusion, any: offered.block || offered.unblock || offered.delete }
}

export function retainVisibleSelectedIds(listedIds: readonly string[], selectedIds: Set<string>) {
  if (!selectedIds.size) return selectedIds
  const visible = new Set(listedIds)
  const retained = new Set([...selectedIds].filter(id => visible.has(id)))
  return retained.size === selectedIds.size ? selectedIds : retained
}

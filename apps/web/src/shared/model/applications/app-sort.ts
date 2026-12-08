const appNameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base'
})

export const compareAppNames = (left: { id: string; name: string }, right: { id: string; name: string }) => {
  const byName = appNameCollator.compare(left.name, right.name)
  return byName === 0 ? left.id.localeCompare(right.id) : byName
}

const pairsOf = (text: string) => {
  const letters = text.toLowerCase()
  return new Set(Array.from({ length: Math.max(letters.length - 1, 0) }, (_, at) => letters.slice(at, at + 2)))
}

/** The names that are most like a wrong one, the closest first. */
export const closest = (names: readonly string[], wanted: string, most = 5) => {
  const pairs = pairsOf(wanted)
  return names
    .map(name => {
      const own = pairsOf(name)
      return { name, likeness: (2 * own.intersection(pairs).size) / (own.size + pairs.size || 1) }
    })
    .filter(({ likeness }) => likeness > 0.3)
    .toSorted((left, right) => right.likeness - left.likeness)
    .slice(0, most)
    .map(({ name }) => name)
}

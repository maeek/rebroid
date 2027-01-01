/** What a search looks at, prepared once: a step has a title, and words that people also use for it. */
export type SearchText = {
  title: string
  titleWords: readonly string[]
  /** The words of its name in code, which say what it is about, such as `vm`. */
  names: readonly string[]
  /**
   * How many words say what it does in code: one for the object itself, and more for a part of it. What it is made
   * from does not count, so a machine from a template is as close to "create vm" as a new one.
   */
  depth: number
  keywords: readonly string[]
  about: readonly string[]
}

/** Without case and accents, so that "usun" finds "Usuń". Ł is a letter of its own to Unicode. */
const plain = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().replaceAll('ł', 'l')

const wordsOf = (text: string) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? []

/** The words in a name of code, such as `vm.createFromTemplate`. */
const codeWords = (uses: string) => [...wordsOf(uses), ...wordsOf(uses.replaceAll(/([a-z])([A-Z])/g, '$1 $2'))]

export const searchText = (entry: {
  title: string
  about: string
  keywords: string
  uses: readonly string[]
}): SearchText => ({
  title: plain(entry.title),
  titleWords: wordsOf(entry.title),
  depth: wordsOf(
    (entry.uses[0].split('.').at(-1) ?? '').replace(/From[A-Z].*$/, '').replaceAll(/([a-z])([A-Z])/g, '$1 $2')
  ).length,
  names: entry.uses.flatMap(uses => [plain(uses), ...codeWords(uses)]),
  keywords: wordsOf(entry.keywords),
  about: wordsOf(entry.about)
})

/** Chinese has no spaces between words, so a part of its text is as good as the start of a word. */
const writesWithoutSpaces = (word: string) => /\p{Script=Han}/u.test(word)

/** How far a word is from what a step is called. Undefined when the step says nothing of it. */
const distance = (word: string, text: SearchText): number | undefined => {
  const isIn = (words: readonly string[]) =>
    words.some(candidate => candidate.startsWith(word) || (writesWithoutSpaces(word) && candidate.includes(word)))
  if (isIn(text.titleWords)) return 0
  if (text.title.includes(word)) return 1
  if (isIn(text.names)) return 2
  if (isIn(text.keywords)) return 3
  return isIn(text.about) ? 5 : undefined
}

/** Every word has to match, in any order. What steps are called counts for more than what else is said about them. */
export const searchSteps = <Entry extends { search: SearchText }>(
  entries: readonly Entry[],
  query: string
): Entry[] => {
  const words = plain(query).split(/\s+/).filter(Boolean)
  return (
    entries
      .flatMap(entry => {
        const distances = words.map(word => distance(word, entry.search))
        if (distances.includes(undefined)) return []
        const score = distances.reduce<number>((sum, value) => sum + (value ?? 0), 0)
        return [{ entry, score }]
      })
      // Of two that match as well, the one that says less besides is the closer one.
      .toSorted(
        (left, right) =>
          left.score - right.score ||
          left.entry.search.depth - right.entry.search.depth ||
          left.entry.search.titleWords.length - right.entry.search.titleWords.length
      )
      .map(({ entry }) => entry)
  )
}

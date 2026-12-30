import { formatBytes } from '@/lib/format-bytes'
import type { FileEntry, FilePlace, FileSource } from './file-source'
import type { Locale } from '@/i18n/locales'
import type { useTranslations } from 'next-intl'

export type FileSort = 'modified' | 'name' | 'size'
export type FileSortDirection = 'asc' | 'desc'

export type FileBrowserTranslator = ReturnType<typeof useTranslations<'sharedUi.fileBrowser'>>

/** Names an entry among those of its place. */
export const fileEntryId = (entry: FileEntry) => entry.path

/** The query of one folder of a source. */
export const fileFolderKey = ({ queryKey }: Pick<FileSource, 'queryKey'>, folder: string) => [...queryKey, folder]

/** The path of something in a folder. The folder at the top of relative paths is empty. */
export const childPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

const holds = (folder: string, path: string) => folder === '' || path === folder || path.startsWith(`${folder}/`)

/** The folders from the topmost one to `path`. */
export const crumbsOf = (
  path: string,
  roots: readonly FilePlace[],
  places: readonly FilePlace[] = []
): readonly [FilePlace, ...FilePlace[]] => {
  const [root = { path, label: path }] = roots
    .filter(place => holds(place.path, path))
    .toSorted((one, other) => other.path.length - one.path.length)
  const crumbs: [FilePlace, ...FilePlace[]] = [root]
  let folder = root.path
  for (const name of path.slice(root.path.length).split('/').filter(Boolean)) {
    folder = childPath(folder, name)
    crumbs.push(places.find(place => place.path === folder) ?? { path: folder, label: name })
  }
  return crumbs
}

export const itemLabel = (t: FileBrowserTranslator, count: number | null) =>
  count === null ? t('folder') : t('items', { count })

export const fileNameError = (t: FileBrowserTranslator, value: string) => {
  const name = value.trim()
  const hasControlCharacter = [...name].some(character => {
    const codePoint = character.codePointAt(0) ?? 0
    return codePoint <= 31 || codePoint === 127
  })
  if (!name) return t('nameErrors.empty')
  if (name === '.' || name === '..') return t('nameErrors.reserved')
  if (name.includes('/') || name.includes('\\')) return t('nameErrors.separator')
  if (hasControlCharacter) return t('nameErrors.control')
  if (name.length > 255) return t('nameErrors.tooLong', { max: 255 })
  return null
}

export const fileEntryDetail = (t: FileBrowserTranslator, entry: FileEntry, locale?: Locale) => {
  if (entry.type === 'directory') return itemLabel(t, entry.itemCount)
  return entry.sizeBytes === null ? '—' : formatBytes(entry.sizeBytes, { precision: 'compact', locale })
}

const sortField = { name: 'name', size: 'sizeBytes', modified: 'modifiedAt' } as const
const isHidden = ({ name }: FileEntry) => name.startsWith('.')

export const filterAndSortFiles = ({
  files,
  query,
  sort,
  direction,
  locale,
  hiddenLast = false
}: {
  files: FileEntry[]
  query: string
  sort: FileSort
  direction: FileSortDirection
  locale: Locale
  /** Names with a leading dot come after the others of their kind, whichever way the names are sorted. */
  hiddenLast?: boolean
}) => {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const matches = normalizedQuery
    ? files.filter(file => file.name.toLocaleLowerCase().includes(normalizedQuery))
    : [...files]
  const { compare } = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const field = sortField[sort]
  return matches.sort((left, right) => {
    if (left.type !== right.type) return left.type === 'directory' ? -1 : 1
    if (hiddenLast && sort === 'name' && isHidden(left) !== isHidden(right)) return isHidden(left) ? 1 : -1
    const leftValue = left[field]
    const rightValue = right[field]
    let order = 0
    if (leftValue !== rightValue) {
      if (leftValue === null) order = -1
      else if (rightValue === null) order = 1
      else if (typeof leftValue === 'number' && typeof rightValue === 'number') order = leftValue - rightValue
      else order = compare(String(leftValue), String(rightValue))
    }
    if (order === 0 && sort !== 'name') order = compare(left.name, right.name)
    return direction === 'asc' ? order : -order
  })
}

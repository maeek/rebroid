import { formatBytes } from '@/lib/format-bytes'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { Locale } from '@/i18n/locales'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'

export type RuntimeFileSort = 'modified' | 'name' | 'size'
export type RuntimeFileSortDirection = 'asc' | 'desc'

const runtimeFilesRootPath = '/data'
export const runtimeInternalStoragePath = '/data/media/0'
export const runtimeDownloadsPath = `${runtimeInternalStoragePath}/Download`

type FilesTranslator = ViewerTranslator<'viewer.files'>

/** Shortcut folders, named as `viewer.files.locations.<key>`. */
export const runtimeFileLocations = [
  { key: 'downloads', path: runtimeDownloadsPath },
  { key: 'internal', path: runtimeInternalStoragePath },
  { key: 'appData', path: runtimeFilesRootPath },
  { key: 'pictures', path: '/data/media/0/Pictures' },
  { key: 'movies', path: '/data/media/0/Movies' },
  { key: 'dcim', path: '/data/media/0/DCIM' },
  { key: 'documents', path: '/data/media/0/Documents' }
] as const

export const runtimePathParts = (path: string) => path.split('/').filter(Boolean)

export const runtimePathForPartIndex = (pathParts: string[], index: number) =>
  `/${pathParts.slice(0, index + 1).join('/')}`

export const runtimeItemLabel = (t: FilesTranslator, count: number | null) =>
  count === null ? t('folder') : t('items', { count })

export const runtimeFileNameError = (t: FilesTranslator, value: string) => {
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

export const runtimeFileEntryDetail = (t: FilesTranslator, entry: ApplicationRuntimeFile, locale?: Locale) => {
  if (entry.type !== 'directory') return formatBytes(entry.sizeBytes ?? 0, { precision: 'compact', locale })
  return runtimeItemLabel(t, entry.itemCount)
}

const imageExtensions = new Set(['gif', 'jpeg', 'jpg', 'png', 'webp'])

export const runtimeFileCanPreview = (entry: ApplicationRuntimeFile) => {
  if (entry.type !== 'file') return false
  const extension = entry.name.split('.').pop()?.toLowerCase()
  return extension ? imageExtensions.has(extension) : false
}

const sortField = { name: 'name', size: 'sizeBytes', modified: 'modifiedAt' } as const

export const filterAndSortRuntimeFiles = ({
  files,
  query,
  sort,
  direction,
  locale
}: {
  files: ApplicationRuntimeFile[]
  query: string
  sort: RuntimeFileSort
  direction: RuntimeFileSortDirection
  locale: Locale
}) => {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const matches = normalizedQuery
    ? files.filter(file => file.name.toLocaleLowerCase().includes(normalizedQuery))
    : [...files]
  const { compare } = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const field = sortField[sort]
  return matches.sort((left, right) => {
    if (left.type !== right.type) return left.type === 'directory' ? -1 : 1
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

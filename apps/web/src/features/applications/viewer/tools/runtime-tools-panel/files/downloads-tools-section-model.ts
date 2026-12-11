import { formatBytes } from '@/lib/format-bytes'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'

export type RuntimeFileSort = 'modified' | 'name' | 'size'
export type RuntimeFileSortDirection = 'asc' | 'desc'

export const runtimeFilesRootPath = '/data'
export const runtimeInternalStoragePath = '/data/media/0'
export const runtimeDownloadsPath = `${runtimeInternalStoragePath}/Download`

export const runtimeFileLocations = [
  { label: 'Downloads', path: runtimeDownloadsPath },
  { label: 'Internal storage', path: runtimeInternalStoragePath },
  { label: 'App data', path: runtimeFilesRootPath },
  { label: 'Pictures', path: '/data/media/0/Pictures' },
  { label: 'Movies', path: '/data/media/0/Movies' },
  { label: 'DCIM', path: '/data/media/0/DCIM' },
  { label: 'Documents', path: '/data/media/0/Documents' }
] as const

export const runtimePathParts = (path: string) => path.split('/').filter(Boolean)

export const runtimePathForPartIndex = (pathParts: string[], index: number) =>
  `/${pathParts.slice(0, index + 1).join('/')}`

export const runtimeItemLabel = (count: number | null) =>
  count === null ? 'Folder' : `${count} item${count === 1 ? '' : 's'}`

export const runtimeFileNameError = (value: string) => {
  const name = value.trim()
  const hasControlCharacter = [...name].some(character => {
    const codePoint = character.codePointAt(0) ?? 0
    return codePoint <= 31 || codePoint === 127
  })
  if (!name) return 'Enter a name.'
  if (name === '.' || name === '..') return 'Choose a different name.'
  if (name.includes('/') || name.includes('\\')) return 'Names cannot contain path separators.'
  if (hasControlCharacter) return 'Names cannot contain control characters.'
  if (name.length > 255) return 'Names cannot exceed 255 characters.'
  return null
}

export const runtimeFileEntryDetail = (entry: ApplicationRuntimeFile) => {
  if (entry.type !== 'directory') return formatBytes(entry.sizeBytes ?? 0, { precision: 'compact' })
  return runtimeItemLabel(entry.itemCount)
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
  direction
}: {
  files: ApplicationRuntimeFile[]
  query: string
  sort: RuntimeFileSort
  direction: RuntimeFileSortDirection
}) => {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const matches = normalizedQuery
    ? files.filter(file => file.name.toLocaleLowerCase().includes(normalizedQuery))
    : [...files]
  const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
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

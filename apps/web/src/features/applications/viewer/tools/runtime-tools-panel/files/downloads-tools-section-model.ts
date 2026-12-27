import { IconFolder, IconFolderDown } from '@tabler/icons-react'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { FileEntry, FilePlace, FileSource } from '@/shared/ui/file-browser/file-source'

const runtimeInternalStoragePath = '/data/media/0'
const runtimeDownloadsPath = `${runtimeInternalStoragePath}/Download`

/** Shortcut folders, named as `viewer.files.locations.<key>`. The first ones have a button of their own. */
const quickLocations = [
  { key: 'downloads', path: runtimeDownloadsPath, Icon: IconFolderDown },
  { key: 'internal', path: runtimeInternalStoragePath, Icon: IconFolder },
  { key: 'appData', path: '/data', Icon: IconFolder }
] as const
const otherLocations = [
  { key: 'pictures', path: '/data/media/0/Pictures' },
  { key: 'movies', path: '/data/media/0/Movies' },
  { key: 'dcim', path: '/data/media/0/DCIM' },
  { key: 'documents', path: '/data/media/0/Documents' }
] as const

/** Where a device keeps its files. Its internal storage has a path bar of its own, though it lies in the app data. */
export const runtimeFileFolders = (
  t: ViewerTranslator<'viewer.files'>
): Pick<FileSource, 'roots' | 'start'> & { places: NonNullable<FileSource['places']> } => {
  const [downloads, internal, appData]: FilePlace[] = quickLocations.map(({ key, ...place }) => ({
    ...place,
    label: t(`locations.${key}`)
  }))
  return {
    start: runtimeDownloadsPath,
    roots: [internal, appData],
    places: {
      quick: [downloads, internal, appData],
      more: otherLocations.map(({ key, path }) => ({ path, label: t(`locations.${key}`) }))
    }
  }
}

const imageExtensions = new Set(['gif', 'jpeg', 'jpg', 'png', 'webp'])

export const runtimeFileCanPreview = (entry: FileEntry) => {
  if (entry.type !== 'file') return false
  const extension = entry.name.split('.').pop()?.toLowerCase()
  return extension ? imageExtensions.has(extension) : false
}

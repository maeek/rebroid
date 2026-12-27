'use client'

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { saveBlob } from '@/lib/save-url'
import { FileBrowser } from '@/shared/ui/file-browser/file-browser'
import { childPath } from '@/shared/ui/file-browser/file-browser-model'
import {
  sharedDriveName,
  SharedFolderError,
  sharedFolderOf,
  type SharedFolder,
  type SharedFolderEntry
} from './shared-folder'
import type { FileEntry, FileSource } from '@/shared/ui/file-browser/file-source'

const entryIn = (folder: string, { name, kind, bytes, modified }: SharedFolderEntry): FileEntry => ({
  name,
  path: childPath(folder, name),
  type: kind === 'folder' ? 'directory' : 'file',
  sizeBytes: bytes,
  itemCount: null,
  modifiedAt: new Date(modified).toISOString()
})

/** A failure of the folder rejects, as that of any other source. */
const settled = <Result,>(act: () => Result) => new Promise<Result>(resolve => resolve(act()))

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

const useSharedFolderSource = (computer: string, folder: SharedFolder): FileSource => {
  const t = useTranslations('sharedUi.sharedFolder')
  const failure = useFailureText()
  return useMemo(
    () => ({
      queryKey: ['shared-folder', computer],
      start: '',
      roots: [{ path: '', label: t('name') }],
      list: path => settled(() => ({ entries: folder.list(path).map(entry => entryIn(path, entry)) })),
      download: ({ name, path }) => saveBlob(folder.read(path), name),
      uploads: {
        parallel: 1,
        send: ({ file, folder: path, overwrite }) =>
          settled(() => {
            const entry = entryIn(path, folder.add(path, file, overwrite))
            return { name: entry.name, entry }
          }),
        isTaken: error => error instanceof SharedFolderError && error.problem === 'taken'
      },
      createFolder: (path, name) => settled(() => entryIn(path, folder.createFolder(path, name))),
      rename: ({ path }, name) => settled(() => entryIn(parentOf(path), folder.rename(path, name))),
      remove: ({ path }) => settled(() => folder.remove(path)),
      failureText: error => (error instanceof SharedFolderError ? t(`errors.${error.problem}`) : failure.message(error))
    }),
    [computer, failure, folder, t]
  )
}

/**
 * The folder that a Remote Desktop session shows on the computer as a drive. The page holds it, so it is there without
 * a session too.
 */
export const SharedFolderSection = ({
  computer,
  onConnect
}: {
  /** The computer, as `sharedFolderOf` names it. Give the section a `key` of it. */
  computer: string
  /** Opens a Remote Desktop session. Left out where none can open. */
  onConnect?: () => void
}) => {
  const t = useTranslations('sharedUi.sharedFolder')
  const queryClient = useQueryClient()
  const folder = useMemo(() => sharedFolderOf(computer), [computer])
  const { state, version } = useSyncExternalStore(folder.subscribe, folder.getSnapshot, folder.getSnapshot)
  const source = useSharedFolderSource(computer, folder)
  const { queryKey } = source
  // The computer changes it too.
  useEffect(() => void queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey, version])

  return (
    <div className='grid min-w-0 gap-4'>
      {state === 'closed' ? (
        <Notice
          title={t('closed.title')}
          description={t('closed.description')}
          actions={
            onConnect ? (
              <Button
                type='button'
                size='sm'
                variant='secondary'
                onClick={onConnect}
              >
                {t('closed.connect')}
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {state === 'refused' ? (
        <Notice
          tone='warning'
          title={t('refused.title')}
          description={t('refused.description')}
        />
      ) : null}
      <p className='max-w-prose text-sm text-foreground-muted'>{t('description', { drive: sharedDriveName })}</p>
      <FileBrowser source={source} />
    </div>
  )
}

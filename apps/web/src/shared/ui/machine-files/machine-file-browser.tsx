'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { saveUrl } from '@/lib/save-url'
import { FileBrowser } from '@/shared/ui/file-browser/file-browser'
import { childPath } from '@/shared/ui/file-browser/file-browser-model'
import { FileUploadArea } from '@/shared/ui/file-browser/file-upload-area'
import type { MachineFileSource } from './machine-file-source'
import type { FilePlace, FileSource } from '@/shared/ui/file-browser/file-source'

const useFileSource = (source: MachineFileSource): FileSource => {
  const t = useTranslations('sharedUi.machineFiles')
  const errors = useTranslations('sharedUi.fileBrowser.uploads.errors')
  const failure = useFailureText()
  return useMemo(() => {
    const { queryKey, start = '', list, downloadHref, upload, maxUploadBytes = Infinity } = source
    const placeOf = (path: string): FilePlace => ({ path, label: path.split('/').at(-1) || t('home') })
    return {
      queryKey,
      start,
      // Until an answer says which folder is the topmost one, no button leads to a folder that may be closed.
      roots: [placeOf(start)],
      hiddenLast: true,
      list: async (folder, signal) => {
        const { entries, truncated, root = '' } = await list(folder, signal)
        return {
          entries: entries.map(({ name, kind, bytes, modifiedAt }) => ({
            name,
            path: childPath(folder, name),
            type: kind === 'folder' ? 'directory' : 'file',
            sizeBytes: bytes,
            itemCount: null,
            modifiedAt
          })),
          truncated,
          root: placeOf(root)
        }
      },
      download: ({ name, path }) => saveUrl(downloadHref(path), name),
      uploads: upload && {
        // One after another, so that many files do not use up what a machine may transfer at once.
        parallel: 1,
        send: async ({ file, folder, signal, onProgress }) => {
          if (file.size > maxUploadBytes) throw new Error(errors('tooLarge', { limit: maxUploadBytes / 1024 ** 2 }))
          const messages = { failed: errors('failed'), timedOut: errors('timedOut') }
          return upload(folder, file, { signal, onProgress, messages })
        }
      },
      failureText: failure.message
    }
  }, [errors, failure, source, t])
}

/** The files of a machine: opens folders below its home folder, saves files in the browser and sends new ones. */
export const MachineFileBrowser = ({ source }: { source: MachineFileSource }) => (
  <FileBrowser source={useFileSource(source)} />
)

/** Sends files to a machine that does not say what it has. They go to the first folder of the source. */
export const MachineFileUpload = ({ source, description }: { source: MachineFileSource; description: string }) => (
  <FileUploadArea
    source={useFileSource(source)}
    description={description}
  />
)

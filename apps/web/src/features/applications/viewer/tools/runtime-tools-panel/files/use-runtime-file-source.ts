'use client'

import { useMemo } from 'react'
import { runtimeFileUploadLimit } from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { getBff } from '@/lib/http/bff'
import { saveUrl } from '@/lib/save-url'
import {
  createApplicationRuntimeDirectoryAction,
  deleteApplicationRuntimeFileAction,
  deleteApplicationRuntimeFilesAction,
  renameApplicationRuntimeFileAction
} from '@/server/orchestrator/applications/actions/runtime/file-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { runtimeFileCanPreview, runtimeFileFolders } from './downloads-tools-section-model'
import { uploadDownloadFileWithProgress } from './upload-download-file'
import type { ApplicationRuntimeFile, ApplicationRuntimeFileDownload } from '@/shared/contracts/application'
import type { FileSource } from '@/shared/ui/file-browser/file-source'

/** The files of a running device. `scope` tells its runs and profiles apart, which have different files. */
export const useRuntimeFileSource = ({
  appId,
  scope,
  canManageFiles
}: {
  appId: string
  scope: string
  canManageFiles: boolean
}): FileSource => {
  const t = useTranslations('viewer.files')
  const errors = useTranslations('sharedUi.fileBrowser.uploads.errors')
  return useMemo(() => {
    const url = (path: string, query: Record<string, string>) =>
      `/api/bff/devices/${encodeURIComponent(appId)}/runtime/files${path}?${new URLSearchParams(query)}`
    return {
      ...runtimeFileFolders(t),
      queryKey: ['runtime-files', scope],
      list: async (path, signal) => ({ entries: await getBff<ApplicationRuntimeFile[]>(url('', { path }), signal) }),
      download: async ({ path }) => {
        const { dataUrl, name } = await getBff<ApplicationRuntimeFileDownload>(url('/download', { path }))
        saveUrl(dataUrl, name)
      },
      previewUrl: entry =>
        runtimeFileCanPreview(entry) ? url('/preview', { path: entry.path, modifiedAt: entry.modifiedAt ?? '' }) : null,
      uploads: {
        parallel: 2,
        send: async ({ folder, ...upload }) => {
          const entry = await uploadDownloadFileWithProgress({
            ...upload,
            appId,
            path: folder,
            messages: {
              failed: errors('failed'),
              invalidResponse: errors('invalidResponse'),
              timedOut: errors('timedOut'),
              tooLarge: errors('tooLarge', { limit: runtimeFileUploadLimit.bytes / 1024 / 1024 })
            }
          })
          return { name: entry.name, entry }
        },
        isTaken: error => error instanceof ActionResultError && error.failure.code === 'runtime_file_exists'
      },
      ...(canManageFiles && {
        createFolder: async (folder: string, name: string) =>
          unwrapActionResult(await createApplicationRuntimeDirectoryAction(appId, folder, name)),
        rename: async ({ path }: { path: string }, name: string) =>
          unwrapActionResult(await renameApplicationRuntimeFileAction(appId, path, name)),
        remove: async ({ path }: { path: string }) => {
          unwrapActionResult(await deleteApplicationRuntimeFileAction(appId, path))
        },
        removeMany: (paths: string[]) => deleteApplicationRuntimeFilesAction(appId, paths)
      })
    }
  }, [appId, canManageFiles, errors, scope, t])
}

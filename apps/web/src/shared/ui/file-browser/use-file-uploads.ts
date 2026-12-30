'use client'

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { fileFolderKey } from './file-browser-model'
import type { FileFolder, FileSource } from './file-source'

type FileUploadStatus = 'canceled' | 'completed' | 'conflict' | 'failed' | 'queued' | 'uploading'

export interface FileUploadItem {
  error?: string
  file: File
  id: string
  /** The name that the file got, once it is there. */
  name?: string
  overwrite: boolean
  path: string
  progress: number
  status: FileUploadStatus
}

/** Waiting for a slot or sending, so it can still be canceled. */
export const isUploadActive = (item: Pick<FileUploadItem, 'status'>) =>
  item.status === 'queued' || item.status === 'uploading'

/** The files on their way to a source. They stop when the component goes, so give it a `key` of the source. */
export const useFileUploads = ({ queryKey, uploads, failureText }: FileSource) => {
  const t = useTranslations('sharedUi.fileBrowser.uploads')
  const queryClient = useQueryClient()
  const [items, setItems] = useState<FileUploadItem[]>([])
  const controllersRef = useRef(new Map<string, AbortController>())
  const parallel = uploads?.parallel ?? 0

  const updateItem = useCallback((id: string, update: Partial<FileUploadItem>) => {
    setItems(current => current.map(item => (item.id === id ? { ...item, ...update } : item)))
  }, [])

  const runUpload = useCallback(
    (item: FileUploadItem) => {
      if (!uploads || controllersRef.current.has(item.id)) return
      const controller = new AbortController()
      controllersRef.current.set(item.id, controller)
      updateItem(item.id, { error: undefined, progress: 0, status: 'uploading' })
      const folderKey = fileFolderKey({ queryKey }, item.path)
      void uploads
        .send({
          file: item.file,
          folder: item.path,
          overwrite: item.overwrite,
          signal: controller.signal,
          onProgress: progress => updateItem(item.id, { progress })
        })
        .then(({ name, entry: uploaded }) => {
          if (uploaded)
            queryClient.setQueryData<FileFolder>(folderKey, current => ({
              ...current,
              entries: [...(current?.entries ?? []).filter(entry => entry.path !== uploaded.path), uploaded]
            }))
          else void queryClient.invalidateQueries({ queryKey: folderKey, exact: true })
          updateItem(item.id, { name, progress: 100, status: 'completed' })
        })
        .catch(error => {
          if (error instanceof DOMException && error.name === 'AbortError') {
            updateItem(item.id, { error: undefined, status: 'canceled' })
            return
          }
          const message = error instanceof Error ? error.message : t('errors.failed')
          updateItem(item.id, {
            error: failureText?.(error) ?? message,
            status: uploads.isTaken?.(error) ? 'conflict' : 'failed'
          })
        })
        .finally(() => {
          controllersRef.current.delete(item.id)
          setItems(current => [...current])
        })
    },
    [failureText, queryClient, queryKey, t, updateItem, uploads]
  )

  useEffect(() => {
    const available = parallel - controllersRef.current.size
    if (available <= 0) return
    items
      .filter(item => item.status === 'queued' && !controllersRef.current.has(item.id))
      .slice(0, available)
      .forEach(runUpload)
  }, [items, parallel, runUpload])

  useEffect(
    () => () => {
      controllersRef.current.forEach(controller => controller.abort())
    },
    []
  )

  const addFiles = useCallback((files: FileList | File[], path: string) => {
    const next = Array.from(files).map(file => ({
      file,
      id: crypto.randomUUID(),
      overwrite: false,
      path,
      progress: 0,
      status: 'queued' as const
    }))
    setItems(current => [...current, ...next])
  }, [])

  const cancel = useCallback(
    (id: string) => {
      const controller = controllersRef.current.get(id)
      if (controller) {
        controller.abort()
        return
      }
      updateItem(id, { status: 'canceled' })
    },
    [updateItem]
  )

  const dismiss = useCallback((id: string) => {
    setItems(current => current.filter(item => item.id !== id))
  }, [])

  const retry = useCallback(
    (id: string, overwrite = false) => {
      updateItem(id, { error: undefined, overwrite, progress: 0, status: 'queued' })
    },
    [updateItem]
  )

  const activeCount = useMemo(() => items.filter(isUploadActive).length, [items])

  /** Once nothing is on its way, says what arrived. The queue keeps the files that still need a person. */
  const settle = useEffectEvent(() => {
    const uploaded = items.filter(item => item.status === 'completed')
    setItems(current => current.filter(item => item.status !== 'completed' && item.status !== 'canceled'))
    if (uploaded.length === 0) return
    // A source may give a file another name when its own is taken.
    const renamed = uploaded.flatMap(({ file, name }) =>
      name && name !== file.name ? [t('renamed', { file: file.name, name })] : []
    )
    toast({
      title: t('uploaded', { count: uploaded.length }),
      description: renamed.slice(0, 3).join('\n') || undefined,
      variant: 'success'
    })
  })
  const active = activeCount > 0
  const wasActive = useRef(false)
  useEffect(() => {
    if (wasActive.current && !active) settle()
    wasActive.current = active
  }, [active])

  return { activeCount, addFiles, cancel, dismiss, items, retry }
}

'use client'

import { useEffect, useRef, useState } from 'react'
import { IconCheck, IconFile } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Surface } from '@/components/ui/surface'
import { uploadApkWithProgress } from '@/features/applications/apks/upload'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { uploadTransferDetails, type UploadTransfer } from '@/lib/http/upload-transfer'
import { useFormatters } from '@/lib/use-formatters'

type UploadItem = {
  file: File
  status: 'queued' | 'uploading' | 'saved' | 'failed' | 'skipped'
  progress: number
  transfer?: UploadTransfer
  error?: string
}

export const useLibraryUploads = (refresh: () => Promise<void>) => {
  const t = useTranslations('applications.apks.upload')
  const failureText = useFailureText()
  const [items, setItems] = useState<UploadItem[]>([])
  const [shared, setShared] = useState(false)
  const [pending, setPending] = useState(false)
  const active = useRef<AbortController | null>(null)

  useEffect(() => () => active.current?.abort(), [])

  const uploadFiles = async (files: File[], publish: boolean) => {
    if (active.current || !files.length) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setShared(publish)
    const entries = files.map<UploadItem>(file =>
      file.name.toLowerCase().endsWith('.apk')
        ? { file, status: 'queued', progress: 0 }
        : { file, status: 'skipped', progress: 0, error: t('chooseApk') }
    )
    setItems(entries)

    const update = (index: number, patch: Partial<UploadItem>) => {
      if (!controller.signal.aborted) {
        setItems(current => current.map((item, position) => (position === index ? { ...item, ...patch } : item)))
      }
    }
    const skipped = entries.filter(({ status }) => status === 'skipped').length
    let saved = 0
    try {
      for (const [index, item] of entries.entries()) {
        if (controller.signal.aborted) return
        if (item.status === 'skipped') continue
        update(index, { status: 'uploading' })
        try {
          await uploadApkWithProgress({
            file: item.file,
            destination: publish ? 'library' : 'account',
            signal: controller.signal,
            failureMessage: t('failed'),
            onProgress: progress => update(index, { progress }),
            onTransfer: transfer => update(index, { transfer })
          })
          saved += 1
          update(index, { status: 'saved', progress: 100, transfer: undefined })
        } catch (error) {
          update(index, {
            status: 'failed',
            transfer: undefined,
            error: failureText.message(error, t('failed'))
          })
        }
      }
      if (controller.signal.aborted) return
      if (saved) await refresh()
      // What was saved is in the list now. The queue keeps what still needs a person.
      setItems(current => current.filter(({ status }) => status !== 'saved'))
      const failed = entries.length - saved - skipped
      if (failed + skipped === 0)
        toast({ title: t(publish ? 'queue.sharedAll' : 'queue.savedAll', { count: saved }), variant: 'success' })
      else
        toast({
          title: t(publish ? 'queue.summaryShared' : 'queue.summaryUploaded', { saved, count: entries.length }),
          description: [
            ...(failed ? [t('queue.summaryFailed', { count: failed })] : []),
            ...(skipped ? [t('queue.summarySkipped', { count: skipped })] : [])
          ].join(' · '),
          variant: saved ? 'warning' : 'danger'
        })
    } finally {
      active.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return {
    items,
    pending,
    shared,
    addFiles: (files: File[], publish = false) => void uploadFiles(files, publish),
    clear: () => setItems([])
  }
}

export const ApkLibraryUploadQueue = ({
  items,
  pending,
  shared,
  addFiles,
  clear
}: ReturnType<typeof useLibraryUploads>) => {
  const t = useTranslations('applications.apks.upload.queue')
  const formatters = useFormatters()
  if (!items.length) return null
  const saved = items.filter(item => item.status === 'saved').length
  const failed = items.filter(item => item.status === 'failed')
  const skipped = items.filter(item => item.status === 'skipped').length
  const summary = [
    pending ? t(shared ? 'summaryShared' : 'summaryUploaded', { saved, count: items.length }) : '',
    failed.length ? t('summaryFailed', { count: failed.length }) : '',
    skipped ? t('summarySkipped', { count: skipped }) : ''
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Surface
      level='panel'
      className='grid min-w-0 gap-2 px-4 py-3'
    >
      <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1'>
        <div className='min-w-0'>
          <h2 className='text-sm font-medium'>{t('title')}</h2>
          <p
            role='status'
            className='text-xs text-foreground-muted'
          >
            {summary}
          </p>
        </div>
        {!pending ? (
          <div className='flex gap-1'>
            {failed.length ? (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() =>
                  addFiles(
                    failed.map(item => item.file),
                    shared
                  )
                }
              >
                {t('retryFailed')}
              </Button>
            ) : null}
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={clear}
            >
              {t('clear')}
            </Button>
          </div>
        ) : null}
      </div>
      <ul
        aria-label={t('results')}
        className='scrollbar-thin max-h-44 min-w-0 divide-y divide-surface-border/50 overflow-y-auto overscroll-contain'
      >
        {items.map(({ file, status, progress, transfer, error }, index) => {
          const uploading = status === 'uploading'
          let label = shared && status === 'saved' ? t('status.shared') : t(`status.${status}`)
          if (uploading && progress === 100) label = t('inspecting')
          else if (uploading) {
            label = [
              t('uploadingProgress', { progress }),
              ...uploadTransferDetails(transfer, { includeSizes: false })
            ].join(' · ')
          }
          return (
            <li
              key={index}
              className='grid gap-1.5 py-2'
            >
              <div className='flex min-w-0 items-center gap-2.5'>
                {status === 'saved' ? (
                  <IconCheck
                    aria-hidden
                    className='size-4 shrink-0 text-success'
                  />
                ) : (
                  <IconFile
                    aria-hidden
                    className='size-4 shrink-0 text-foreground-muted'
                  />
                )}
                <span
                  className='min-w-0 flex-1 truncate text-sm font-medium'
                  title={file.name}
                >
                  {file.name}
                </span>
                <span className='hidden shrink-0 text-xs tabular-nums text-foreground-muted sm:inline'>
                  {formatters.bytes(file.size)}
                </span>
                <span className='shrink-0 text-xs tabular-nums text-foreground-muted'>{label}</span>
              </div>
              {error ? <p className='ml-6.5 wrap-anywhere text-xs text-danger'>{error}</p> : null}
              {uploading && progress < 100 ? (
                <OperationProgress
                  value={progress}
                  label={t('progress', { name: file.name })}
                />
              ) : null}
            </li>
          )
        })}
      </ul>
    </Surface>
  )
}

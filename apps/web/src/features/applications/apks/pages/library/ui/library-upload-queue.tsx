'use client'

import { useEffect, useRef, useState } from 'react'
import { IconCheck, IconFile, IconUpload } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Surface } from '@/components/ui/surface'
import { uploadApkWithProgress } from '@/features/applications/apks/upload'
import { formatBytes } from '@/lib/format-bytes'

type UploadItem = {
  file: File
  status: 'queued' | 'uploading' | 'published' | 'failed' | 'skipped'
  progress: number
  error?: string
}

export const useLibraryUploads = (refresh: () => Promise<void>) => {
  const [items, setItems] = useState<UploadItem[]>([])
  const [pending, setPending] = useState(false)
  const active = useRef<AbortController | null>(null)

  useEffect(() => () => active.current?.abort(), [])

  const uploadFiles = async (files: File[]) => {
    if (active.current || !files.length) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    const entries = files.map<UploadItem>(file =>
      file.name.toLowerCase().endsWith('.apk')
        ? { file, status: 'queued', progress: 0 }
        : { file, status: 'skipped', progress: 0, error: 'Choose an .apk file.' }
    )
    setItems(entries)

    const update = (index: number, patch: Partial<UploadItem>) => {
      if (!controller.signal.aborted) {
        setItems(current => current.map((item, position) => (position === index ? { ...item, ...patch } : item)))
      }
    }
    let published = 0
    try {
      for (const [index, item] of entries.entries()) {
        if (controller.signal.aborted) return
        if (item.status === 'skipped') continue
        update(index, { status: 'uploading' })
        try {
          await uploadApkWithProgress({
            file: item.file,
            destination: 'library',
            signal: controller.signal,
            onProgress: progress => update(index, { progress })
          })
          published += 1
          update(index, { status: 'published', progress: 100 })
        } catch (error) {
          update(index, {
            status: 'failed',
            error: error instanceof Error ? error.message : 'APK upload failed.'
          })
        }
      }
      if (published && !controller.signal.aborted) await refresh()
    } finally {
      active.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return {
    items,
    pending,
    addFiles: (files: File[]) => void uploadFiles(files),
    clear: () => setItems([])
  }
}

export const ApkLibraryUploadButton = ({
  disabled,
  onFiles
}: {
  disabled: boolean
  onFiles: (files: File[]) => void
}) => {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type='file'
        accept='.apk,application/vnd.android.package-archive'
        aria-label='APK files to share'
        multiple
        hidden
        disabled={disabled}
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (files.length) onFiles(files)
        }}
      />
      <Button
        type='button'
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <IconUpload aria-hidden />
        Upload APKs
      </Button>
    </>
  )
}

const statusLabels = {
  queued: 'Queued',
  uploading: 'Uploading',
  published: 'Shared',
  failed: 'Failed',
  skipped: 'Skipped'
}

export const ApkLibraryUploadQueue = ({ items, pending, addFiles, clear }: ReturnType<typeof useLibraryUploads>) => {
  if (!items.length) return null
  const published = items.filter(item => item.status === 'published').length
  const failed = items.filter(item => item.status === 'failed')
  const skipped = items.filter(item => item.status === 'skipped').length
  const summary = [
    `${published} of ${items.length} shared`,
    failed.length ? `${failed.length} failed` : '',
    skipped ? `${skipped} skipped` : ''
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
          <h2 className='text-sm font-medium'>APK uploads</h2>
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
                onClick={() => addFiles(failed.map(item => item.file))}
              >
                Retry failed
              </Button>
            ) : null}
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={clear}
            >
              Clear results
            </Button>
          </div>
        ) : null}
      </div>
      <ul
        aria-label='Upload results'
        className='scrollbar-thin max-h-44 min-w-0 divide-y divide-surface-border/50 overflow-y-auto overscroll-contain'
      >
        {items.map(({ file, status, progress, error }, index) => {
          const uploading = status === 'uploading'
          let label = statusLabels[status]
          if (uploading) label = progress === 100 ? 'Inspecting…' : `Uploading ${progress}%`
          return (
            <li
              key={index}
              className='grid gap-1.5 py-2'
            >
              <div className='flex min-w-0 items-center gap-2.5'>
                {status === 'published' ? (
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
                  {formatBytes(file.size)}
                </span>
                <span className='shrink-0 text-xs tabular-nums text-foreground-muted'>{label}</span>
              </div>
              {error ? <p className='ml-6.5 wrap-anywhere text-xs text-danger'>{error}</p> : null}
              {uploading && progress < 100 ? (
                <OperationProgress
                  value={progress}
                  label={`Upload progress for ${file.name}`}
                />
              ) : null}
            </li>
          )
        })}
      </ul>
    </Surface>
  )
}

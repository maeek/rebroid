'use client'

import { useRef } from 'react'
import { IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { Input } from '@/components/ui/input'
import { FileUploadQueue } from './file-upload-queue'
import { useFileUploads } from './use-file-uploads'
import type { FileSource } from './file-source'

/** A place to drop files for the first folder of a source, without what the folder holds. */
export const FileUploadArea = ({ source, description }: { source: FileSource; description: string }) => {
  const t = useTranslations('sharedUi.fileBrowser')
  const input = useRef<HTMLInputElement>(null)
  const uploads = useFileUploads(source)
  const send = (files: FileList | File[]) => uploads.addFiles(files, source.start)
  return (
    <FileDropZone
      className='grid gap-4'
      onFiles={send}
      description={t('destination', { path: source.start })}
    >
      <Input
        ref={input}
        type='file'
        multiple
        className='hidden'
        aria-label={t('uploadFiles')}
        onChange={event => {
          if (event.target.files) send(event.target.files)
          // The same file can be chosen again.
          event.target.value = ''
        }}
      />
      <div className='grid justify-items-center gap-4 rounded-panel border border-dashed border-surface-border px-6 py-10 text-center'>
        <p className='max-w-prose text-sm text-foreground-muted'>{description}</p>
        <Button
          type='button'
          onClick={() => input.current?.click()}
        >
          <IconUpload className='size-4' />
          {t('uploadFiles')}
        </Button>
      </div>
      <FileUploadQueue
        activeCount={uploads.activeCount}
        items={uploads.items}
        onCancel={uploads.cancel}
        onDismiss={uploads.dismiss}
        onRetry={uploads.retry}
      />
    </FileDropZone>
  )
}

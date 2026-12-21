'use client'

import { useRef, useState } from 'react'
import { IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ApkLibraryDropOverlay } from './catalog-drop-overlay'
import { ApkUploadDialog, type UploadDraft } from './catalog-upload-dialog'
import { ApkLibraryUploadQueue, useLibraryUploads } from './catalog-upload-queue'

/**
 * Uploading APKs from any list of them: the Upload button, dropping files on the page, the upload dialog and the
 * queue of running uploads. Renders nothing for people who may not upload.
 */
export const useApkUploadControls = ({
  canUpload,
  canPublish,
  disabled,
  refresh
}: {
  canUpload: boolean
  canPublish: boolean
  /** Holds off new uploads, for instance while the list loads or a sheet covers it. */
  disabled: boolean
  refresh: () => Promise<void>
}) => {
  const t = useTranslations('applications.apks.catalog')
  const [draft, setDraft] = useState<UploadDraft | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const uploads = useLibraryUploads(refresh)
  const mayUpload = canUpload || canPublish
  const start = (files: File[]) => setDraft({ files, audience: canUpload ? 'account' : 'shared' })
  const busy = disabled || uploads.pending

  return {
    mayUpload,
    pending: uploads.pending,
    button: mayUpload ? (
      <Button
        ref={trigger}
        variant='secondary'
        disabled={busy}
        onClick={() => start([])}
      >
        <IconUpload aria-hidden />
        {t('upload')}
      </Button>
    ) : null,
    queue: <ApkLibraryUploadQueue {...uploads} />,
    layers: mayUpload ? (
      <>
        <ApkLibraryDropOverlay
          disabled={busy || Boolean(draft)}
          onFiles={start}
        />
        <ApkUploadDialog
          draft={draft}
          setDraft={setDraft}
          canUpload={canUpload}
          canPublish={canPublish}
          finalFocus={trigger}
          onConfirm={(files, shared) => {
            if (busy || (shared ? !canPublish : !canUpload)) return
            uploads.addFiles(files, shared)
            setDraft(null)
          }}
        />
      </>
    ) : null
  }
}

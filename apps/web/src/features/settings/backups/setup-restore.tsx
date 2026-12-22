'use client'

import { useRef, useState } from 'react'
import { IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Surface } from '@/components/ui/surface'
import { useFailureText } from '@/hooks/use-failure-text'
import { pagePath } from '@/shared/navigation/path'
import { setupRestoreApi } from './model/restore-api'
import { uploadBackupFile } from './model/upload-backup-file'
import { RestoreBackupDialog } from './restore-backup-dialog'
import { RestoringScreen } from './restoring-screen'

/**
 * Restore from backup on the setup screen of a fresh install: the initial administrator uploads a backup
 * made on another host, checks it and restores it instead of setting the instance up from scratch.
 */
export const SetupRestore = () => {
  const t = useTranslations('settingsBackups.setup')
  const tRestoring = useTranslations('settingsBackups.restoring')
  const failureText = useFailureText()
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadAbort = useRef<AbortController | null>(null)
  const [upload, setUpload] = useState<{ fileName: string; percent: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploaded, setUploaded] = useState<{ fileName: string; passphraseProtected?: boolean } | null>(null)
  const fileName = uploaded?.fileName ?? null
  const [dialogOpen, setDialogOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)

  const uploadFile = async (file: File) => {
    if (uploadAbort.current) return
    const controller = new AbortController()
    uploadAbort.current = controller
    setUploadError(null)
    setUpload({ fileName: file.name, percent: 0 })
    try {
      const stored = await uploadBackupFile(file, {
        purpose: 'setup',
        signal: controller.signal,
        onProgress: percent => setUpload({ fileName: file.name, percent })
      })
      setUploaded({ fileName: stored.fileName, passphraseProtected: stored.manifest?.passphraseProtected })
      setDialogOpen(true)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setUploadError(failureText.message(error, t('uploadFailed')))
    } finally {
      uploadAbort.current = null
      setUpload(null)
    }
  }

  if (restoring)
    return (
      <div className='fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-background p-4 sm:p-6'>
        <Surface
          level='panel'
          className='grid w-full max-w-xl min-w-0 p-6 sm:p-8'
        >
          <RestoringScreen
            observe={setupRestoreApi.observe}
            // The restored accounts replace this one, so sign in with an account from the backup.
            onBack={() => window.location.assign(pagePath('/login'))}
            onBlockedClose={() => setRestoring(false)}
            blockedCloseLabel={tRestoring('backToSetup')}
          />
        </Surface>
      </div>
    )

  return (
    <section
      aria-labelledby='setup-restore-heading'
      className='grid gap-3 border-t border-surface-border pt-5'
    >
      <div className='grid gap-1'>
        <h2
          id='setup-restore-heading'
          className='text-base font-medium'
        >
          {t('heading')}
        </h2>
        <p className='text-sm text-foreground-muted'>{t('description')}</p>
      </div>
      <input
        ref={fileInput}
        type='file'
        accept='.zip,application/zip'
        className='sr-only'
        tabIndex={-1}
        aria-hidden
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void uploadFile(file)
        }}
      />
      {upload ? (
        <Notice
          tone='info'
          title={t('uploadingTitle', { fileName: upload.fileName })}
          description={t('uploadingDescription', { percent: upload.percent })}
          actions={
            <Button
              size='sm'
              variant='outline'
              onClick={() => uploadAbort.current?.abort()}
            >
              {t('cancelUpload')}
            </Button>
          }
        >
          <OperationProgress
            className='mt-1'
            value={upload.percent}
            label={t('uploadProgress')}
          />
        </Notice>
      ) : (
        <div className='flex flex-wrap gap-2'>
          <Button
            type='button'
            variant='outline'
            onClick={() => fileInput.current?.click()}
          >
            <IconRestore className='size-4' />
            {t('restoreFromBackup')}
          </Button>
          {fileName && !dialogOpen ? (
            <Button
              type='button'
              variant='ghost'
              onClick={() => setDialogOpen(true)}
            >
              {t('checkAgain', { fileName })}
            </Button>
          ) : null}
        </div>
      )}
      {uploadError ? (
        <Notice
          tone='danger'
          title={t('uploadFailedTitle')}
          description={uploadError}
        />
      ) : null}
      <RestoreBackupDialog
        open={dialogOpen}
        fileName={fileName}
        passphraseProtected={uploaded?.passphraseProtected}
        api={setupRestoreApi}
        onOpenChange={setDialogOpen}
        onRestoreStarted={() => {
          setDialogOpen(false)
          setRestoring(true)
        }}
      />
    </section>
  )
}

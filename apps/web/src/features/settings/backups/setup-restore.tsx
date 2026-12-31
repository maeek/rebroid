'use client'

import { useRef, useState } from 'react'
import { IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { OperationProgress } from '@/components/ui/operation-progress'
import { panelSurfaceClassName, Surface } from '@/components/ui/surface'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { setupRestoreApi } from './model/restore-api'
import { uploadBackupFile } from './model/upload-backup-file'
import { RestoreBackupDialog } from './restore-backup-dialog'
import { RestoringScreen } from './restoring-screen'

/**
 * The backup step of a fresh install: the initial administrator drops or chooses a backup made on another
 * host, checks it and restores it instead of setting the instance up from scratch.
 */
export const SetupRestore = () => {
  const t = useTranslations('settingsBackups.setup')
  const tRestoring = useTranslations('settingsBackups.restoring')
  const failureText = useFailureText()
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadAbort = useRef<AbortController | null>(null)
  const [upload, setUpload] = useState<{ fileName: string; percent: number } | null>(null)
  const [uploaded, setUploaded] = useState<{ fileName: string; passphraseProtected?: boolean } | null>(null)
  const fileName = uploaded?.fileName ?? null
  const [dialogOpen, setDialogOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)

  const uploadFile = async (file: File) => {
    if (uploadAbort.current) return
    const controller = new AbortController()
    uploadAbort.current = controller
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
        failureText.toast(t('uploadFailedTitle'), error)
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
    <>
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
      <FileDropZone
        disabled={upload !== null}
        onFiles={([file]) => void uploadFile(file)}
        className={cn(panelSurfaceClassName, 'grid min-h-52 content-center gap-4 p-6 sm:p-8')}
      >
        {upload ? (
          <div className='mx-auto grid w-full max-w-xl gap-2 text-sm'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <p
                role='status'
                className='min-w-0 font-medium [overflow-wrap:anywhere]'
              >
                {t('uploadingTitle', { fileName: upload.fileName })}
              </p>
              <Button
                size='sm'
                variant='outline'
                onClick={() => uploadAbort.current?.abort()}
              >
                {t('cancelUpload')}
              </Button>
            </div>
            <OperationProgress
              value={upload.percent}
              label={t('uploadProgress')}
            />
            <p className='text-foreground-muted'>{t('uploadingDescription', { percent: upload.percent })}</p>
          </div>
        ) : (
          <div className='grid justify-items-center gap-4 text-center'>
            <p className='text-sm'>{t('drop')}</p>
            <div className='flex flex-wrap justify-center gap-2'>
              <Button
                type='button'
                variant='outline'
                onClick={() => fileInput.current?.click()}
              >
                <IconRestore className='size-4' />
                {t('choose')}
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
            <p className='max-w-xl text-sm text-foreground-muted'>{t('replaces')}</p>
          </div>
        )}
      </FileDropZone>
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
    </>
  )
}

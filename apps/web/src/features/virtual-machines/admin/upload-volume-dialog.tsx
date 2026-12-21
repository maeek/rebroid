'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { toast } from '@/hooks/use-toast'
import { formatBytes } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import {
  maxVolumeUploadBytes,
  suggestedVolumeName,
  volumeUploadFileIssue,
  volumeUploadNameIssue
} from '@/shared/model/virtual-machines/volume-upload-input'
import { uploadVolumeImage, VolumeUploadError, type VolumeUploadFailure } from './upload-volume-image'
import type { VolumePool } from './volume-actions'

const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/**
 * Uploads an image file into an active storage pool as a new volume. The file streams from the browser through the
 * edge to the orchestrator; progress shows while it runs and Cancel stops it, which removes the partial volume.
 */
export const UploadVolumeDialog = ({
  open,
  pool,
  onOpenChange,
  onUploaded
}: {
  open: boolean
  pool: VolumePool
  onOpenChange: (open: boolean) => void
  /** Called with the new volume's name after it is uploaded, in place of refreshing the page. */
  onUploaded?: (name: string) => void
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.upload')
  const router = useRouter()
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<VolumeUploadFailure | null>(null)
  const controller = useRef<AbortController | null>(null)

  const trimmed = name.trim()
  const nameIssue = volumeUploadNameIssue(trimmed)
  const fileIssue = file ? volumeUploadFileIssue(file.size) : null
  const ready = file !== null && nameIssue === null && fileIssue === null
  const nameError =
    (touched && nameIssue ? t(`errors.${nameIssue}`) : undefined) ??
    (failure === 'exists' ? t('failures.exists') : undefined)
  const general = failure && failure !== 'exists' ? failure : null

  const choose = (chosen: File | null) => {
    setFailure(null)
    setFile(chosen)
    if (chosen && (name === '' || !touched)) setName(suggestedVolumeName(chosen.name))
  }

  const submit = async () => {
    if (!file || !ready || pending) return
    const abort = new AbortController()
    controller.current = abort
    setPending(true)
    setFailure(null)
    setProgress(0)
    try {
      await uploadVolumeImage(
        file,
        { hostId: pool.hostId, poolUuid: pool.uuid, name: trimmed },
        { onProgress: setProgress, signal: abort.signal }
      )
      toast({ title: t('done', { name: trimmed }), variant: 'success' })
      onOpenChange(false)
      if (onUploaded) onUploaded(trimmed)
      else router.refresh()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        toast({ title: t('canceled'), variant: 'neutral' })
        router.refresh()
        return
      }
      setFailure(error instanceof VolumeUploadError ? error.reason : 'failed')
    } finally {
      controller.current = null
      setPending(false)
      setProgress(null)
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setFile(null)
        setName('')
        setTouched(false)
        setFailure(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-xl'
        drawerClassName='max-h-[92dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description', { pool: pool.name })}</ResponsiveDialogDescription>
          </DialogHeader>
          <form
            className='grid min-w-0 gap-4'
            onSubmit={event => {
              event.preventDefault()
              void submit()
            }}
          >
            <FormField
              layout='vertical'
              label={t('file')}
              description={t('fileDescription', { size: formatBytes(maxVolumeUploadBytes, { precision: 'compact' }) })}
              required
              error={fileIssue ? t(`errors.${fileIssue}`) : undefined}
            >
              <FileUploadField
                accept='.qcow2,.raw,.img,.iso'
                disabled={pending}
                aria-label={t('file')}
                onChange={event => choose(event.target.files?.[0] ?? null)}
              />
            </FormField>
            <FormField
              layout='vertical'
              label={t('name')}
              description={t('nameDescription')}
              required
              error={nameError}
            >
              <Input
                name='name'
                required
                maxLength={128}
                autoComplete='off'
                autoCapitalize='none'
                spellCheck={false}
                disabled={pending}
                value={name}
                onChange={event => {
                  setFailure(null)
                  setName(event.target.value)
                }}
                onBlur={() => setTouched(true)}
              />
            </FormField>
            {pending ? (
              <div className='grid gap-1.5'>
                <div className='flex items-center justify-between gap-2 text-xs text-foreground-muted'>
                  <span>{t('uploading')}</span>
                  <span className='tabular-nums'>{progress === null ? '' : `${progress}%`}</span>
                </div>
                <OperationProgress
                  value={progress}
                  label={t('progress')}
                />
              </div>
            ) : null}
            {general ? (
              <Notice
                tone='danger'
                title={t(`failures.${general}`)}
              />
            ) : null}
            <DialogActions
              onCancel={() => (pending ? controller.current?.abort() : onOpenChange(false))}
              cancelLabel={pending ? t('cancelUpload') : undefined}
              cancelDisabled={false}
              disabled={!ready}
              pending={pending}
              pendingLabel={t('pending')}
              submitLabel={t('submit')}
            />
          </form>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

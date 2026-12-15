'use client'

import { useId, useRef, type RefObject } from 'react'
import { IconFile, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import type { ApkAudience } from './catalog-audience'

export type UploadDraft = { files: File[]; audience: ApkAudience }

export function ApkUploadDialog({
  draft,
  setDraft,
  canUpload,
  canPublish,
  finalFocus,
  onConfirm
}: {
  draft: UploadDraft | null
  setDraft: (draft: UploadDraft | null) => void
  canUpload: boolean
  canPublish: boolean
  finalFocus: RefObject<HTMLButtonElement | null>
  onConfirm: (files: File[], shared: boolean) => void
}) {
  const t = useTranslations('applications.apks.upload.dialog')
  const tAudience = useTranslations('applications.apks.audience')
  const input = useRef<HTMLInputElement>(null)
  const choose = useRef<HTMLButtonElement>(null)
  const audienceHeading = useId()
  const shared = draft?.audience === 'shared'
  const files = draft?.files ?? []
  const addFiles = (added: File[]) => {
    if (!draft || !added.length) return
    setDraft({ ...draft, files: [...files, ...added] })
  }
  const valid = files.some(file => file.name.toLowerCase().endsWith('.apk'))
  return (
    <Dialog
      open={Boolean(draft)}
      onOpenChange={open => {
        if (!open) setDraft(null)
      }}
    >
      <DialogContent
        initialFocus={choose}
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <FileDropZone
          onFiles={addFiles}
          className='grid gap-3'
        >
          <div className='flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-control border border-dashed border-control-border-strong px-3 py-4'>
            <input
              ref={input}
              type='file'
              accept='.apk,application/vnd.android.package-archive'
              aria-label={t('filesInput')}
              multiple
              hidden
              onChange={event => {
                addFiles(Array.from(event.currentTarget.files ?? []))
                event.currentTarget.value = ''
              }}
            />
            <Button
              ref={choose}
              variant='outline'
              onClick={() => input.current?.click()}
            >
              {files.length ? t('addFiles') : t('chooseFiles')}
            </Button>
            <span className='text-xs text-foreground-muted'>{t('dropHint')}</span>
          </div>
          {files.length > 0 && (
            <ul
              aria-label={t('selectedFiles')}
              className='scrollbar-thin max-h-40 min-w-0 divide-y divide-surface-border overflow-y-auto overscroll-contain'
            >
              {files.map((file, i) => (
                <li
                  key={i}
                  className='flex items-center gap-2 py-1 text-sm'
                >
                  <IconFile
                    aria-hidden
                    className='size-4 shrink-0 text-foreground-muted'
                  />
                  <span
                    className='min-w-0 flex-1 wrap-anywhere'
                    translate='no'
                  >
                    {file.name}
                    {!file.name.toLowerCase().endsWith('.apk') && (
                      <span className='block text-xs text-danger'>{t('notApk')}</span>
                    )}
                  </span>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label={t('remove', { name: file.name })}
                    onClick={() =>
                      draft && setDraft({ ...draft, files: files.filter((_, position) => position !== i) })
                    }
                  >
                    <IconX aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </FileDropZone>
        <div className='grid gap-1.5'>
          <h3
            id={audienceHeading}
            className='text-sm font-medium'
          >
            {t('audienceHeading')}
          </h3>
          {canUpload && canPublish ? (
            <RadioGroup
              aria-labelledby={audienceHeading}
              value={draft?.audience ?? 'account'}
              onValueChange={(audience: UploadDraft['audience']) => {
                if (draft) setDraft({ ...draft, audience })
              }}
              className='grid gap-1'
            >
              <RadioOption value='account'>{tAudience('account')}</RadioOption>
              <RadioOption value='shared'>{tAudience('shared')}</RadioOption>
            </RadioGroup>
          ) : null}
          <p className='text-sm text-foreground-muted'>{shared ? t('sharedDescription') : t('privateDescription')}</p>
        </div>
        <DialogActions
          cancelVariant='outline'
          onCancel={() => setDraft(null)}
          disabled={!draft || !valid || (shared ? !canPublish : !canUpload)}
          onSubmit={() => onConfirm(files, shared)}
          submitLabel={shared ? t('submitShared') : t('submitPrivate')}
        />
      </DialogContent>
    </Dialog>
  )
}

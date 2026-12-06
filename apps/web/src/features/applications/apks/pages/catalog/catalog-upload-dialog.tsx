'use client'

import { useId, useRef, type RefObject } from 'react'
import { IconFile, IconX } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FileDropZone } from '@/components/ui/file-drop-zone'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { apkAudienceLabels } from './catalog-audience'

export type UploadDraft = { files: File[]; audience: keyof typeof apkAudienceLabels }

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
          <DialogTitle>Upload APK</DialogTitle>
          <DialogDescription>Choose Android app packages to add to your library.</DialogDescription>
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
              aria-label='APK files'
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
              {files.length ? 'Add files' : 'Choose files'}
            </Button>
            <span className='text-xs text-foreground-muted'>or drop .apk files here</span>
          </div>
          {files.length > 0 && (
            <ul
              aria-label='Selected files'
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
                      <span className='block text-xs text-danger'>
                        Requires an .apk file. This file will be skipped.
                      </span>
                    )}
                  </span>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label={`Remove ${file.name}`}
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
            Who can use these files?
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
              <RadioOption value='account'>{apkAudienceLabels.account}</RadioOption>
              <RadioOption value='shared'>{apkAudienceLabels.shared}</RadioOption>
            </RadioGroup>
          ) : null}
          <p className='text-sm text-foreground-muted'>
            {shared
              ? 'Everyone with APK library access can use these files on their devices.'
              : 'Only you can use these files from your library.'}
          </p>
        </div>
        <DialogFooter>
          <Button
            variant='outline'
            onClick={() => setDraft(null)}
          >
            Cancel
          </Button>
          <Button
            disabled={!draft || !valid || (shared ? !canPublish : !canUpload)}
            onClick={() => onConfirm(files, shared)}
          >
            {shared ? 'Upload and share' : 'Upload privately'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useValueChange } from '@/hooks/use-value-change'
import { runtimeFileNameError } from './downloads-tools-section-model'
import type { ApplicationRuntimeFile } from '@/shared/contracts/application'

const RuntimeFileNameDialog = ({
  description,
  initialName,
  label,
  onOpenChange,
  onClosed,
  onSubmit,
  open,
  submitLabel,
  title
}: {
  description: string
  initialName: string
  label: string
  onOpenChange: (open: boolean) => void
  onClosed?: () => void
  onSubmit: (name: string) => Promise<boolean>
  open: boolean
  submitLabel: string
  title: string
}) => {
  const t = useTranslations('viewer.files')
  const [name, setName] = useState(initialName)
  const [pending, setPending] = useState(false)
  const nameError = runtimeFileNameError(t, name)

  useValueChange([initialName, open], () => {
    if (open) setName(initialName)
  })

  const submit = async () => {
    const normalized = name.trim()
    if (nameError) return
    setPending(true)
    const succeeded = await onSubmit(normalized)
    setPending(false)
    if (succeeded) onOpenChange(false)
  }

  return (
    <Dialog
      modal
      open={open}
      onOpenChangeComplete={nextOpen => {
        if (!nextOpen) onClosed?.()
      }}
      onOpenChange={nextOpen => {
        if (!pending) onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        className='sm:max-w-md'
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FormField
          layout='vertical'
          label={label}
          required
          error={nameError}
        >
          <Input
            value={name}
            maxLength={255}
            disabled={pending}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
          />
        </FormField>
        <DialogActions
          cancelClassName='max-sm:min-h-11'
          submitClassName='max-sm:min-h-11'
          pending={pending}
          pendingLabel={t('saving')}
          disabled={Boolean(nameError)}
          onSubmit={() => void submit()}
          submitLabel={submitLabel}
        />
      </DialogContent>
    </Dialog>
  )
}

export const RuntimeFileDialogs = ({
  bulkDeleteEntries,
  createOpen,
  deleteEntry,
  onBulkDelete,
  onBulkDeleteEntriesChange,
  onCreate,
  onCreateOpenChange,
  onActionClosed,
  onDelete,
  onDeleteEntryChange,
  onRename,
  onRenameEntryChange,
  renameEntry
}: {
  /** The selected entries waiting for a bulk delete confirmation. */
  bulkDeleteEntries: ApplicationRuntimeFile[] | null
  createOpen: boolean
  deleteEntry: ApplicationRuntimeFile | null
  onBulkDelete: (entries: ApplicationRuntimeFile[]) => Promise<void>
  onBulkDeleteEntriesChange: (entries: ApplicationRuntimeFile[] | null) => void
  onCreate: (name: string) => Promise<boolean>
  onCreateOpenChange: (open: boolean) => void
  onActionClosed: () => void
  onDelete: (entry: ApplicationRuntimeFile) => Promise<boolean>
  onDeleteEntryChange: (entry: ApplicationRuntimeFile | null) => void
  onRename: (entry: ApplicationRuntimeFile, name: string) => Promise<boolean>
  onRenameEntryChange: (entry: ApplicationRuntimeFile | null) => void
  renameEntry: ApplicationRuntimeFile | null
}) => {
  const t = useTranslations('viewer.files')
  const [deletePending, setDeletePending] = useState(false)
  const [bulkDeletePending, setBulkDeletePending] = useState(false)

  return (
    <>
      <RuntimeFileNameDialog
        open={createOpen}
        title={t('create.title')}
        description={t('create.description')}
        label={t('create.label')}
        initialName=''
        submitLabel={t('create.title')}
        onOpenChange={onCreateOpenChange}
        onSubmit={onCreate}
      />
      <RuntimeFileNameDialog
        open={renameEntry !== null}
        title={t('rename.title')}
        description={t('rename.description')}
        label={t('rename.label')}
        initialName={renameEntry?.name ?? ''}
        submitLabel={t('rename.submit')}
        onClosed={onActionClosed}
        onOpenChange={open => {
          if (!open) onRenameEntryChange(null)
        }}
        onSubmit={name => (renameEntry ? onRename(renameEntry, name) : Promise.resolve(false))}
      />
      <ConfirmMutationDialog
        open={deleteEntry !== null}
        title={deleteEntry?.type === 'directory' ? t('delete.folderTitle') : t('delete.fileTitle')}
        description={
          deleteEntry?.type === 'directory'
            ? t('delete.folderDescription', { path: deleteEntry.path })
            : t('delete.fileDescription', { path: deleteEntry?.path ?? '' })
        }
        confirmLabel={t('delete.confirm')}
        pendingLabel={t('delete.pending')}
        pending={deletePending}
        onClosed={onActionClosed}
        onOpenChange={open => {
          if (!open) onDeleteEntryChange(null)
        }}
        onConfirm={() => {
          if (!deleteEntry) return
          setDeletePending(true)
          void onDelete(deleteEntry).then(succeeded => {
            setDeletePending(false)
            if (succeeded) onDeleteEntryChange(null)
          })
        }}
      />
      <ConfirmMutationDialog
        open={bulkDeleteEntries !== null}
        title={t('delete.bulkTitle', { count: bulkDeleteEntries?.length ?? 0 })}
        description={
          (bulkDeleteEntries ?? []).some(entry => entry.type === 'directory')
            ? t('delete.bulkWithFolders', { count: bulkDeleteEntries?.length ?? 0 })
            : t('delete.bulkDescription', { count: bulkDeleteEntries?.length ?? 0 })
        }
        details={{
          label: t('delete.showItems'),
          content: (bulkDeleteEntries ?? []).map(entry => entry.name).join(', ')
        }}
        confirmLabel={t('delete.confirm')}
        pendingLabel={t('delete.pending')}
        pending={bulkDeletePending}
        onClosed={onActionClosed}
        onOpenChange={open => {
          if (!open) onBulkDeleteEntriesChange(null)
        }}
        onConfirm={() => {
          if (!bulkDeleteEntries) return
          setBulkDeletePending(true)
          void onBulkDelete(bulkDeleteEntries).finally(() => {
            setBulkDeletePending(false)
            onBulkDeleteEntriesChange(null)
          })
        }}
      />
    </>
  )
}

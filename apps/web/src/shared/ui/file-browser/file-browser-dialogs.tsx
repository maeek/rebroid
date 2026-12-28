'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { fileNameError } from './file-browser-model'
import type { FileEntry } from './file-source'

type FileNameProps = {
  initialName: string
  label: string
  submitLabel: string
  onSubmit: (name: string) => Promise<boolean>
}

const FileNameForm = ({ initialName, label, submitLabel, onSubmit, close }: FileNameProps & { close: () => void }) => {
  const t = useTranslations('sharedUi.fileBrowser')
  const [name, setName] = useState(initialName)
  const { run, pending } = useAction()
  const nameError = fileNameError(t, name)

  return (
    <DialogForm
      submitLabel={submitLabel}
      pendingLabel={t('saving')}
      pending={pending}
      submitDisabled={Boolean(nameError)}
      onSubmit={() =>
        void run(async () => {
          if (await onSubmit(name.trim())) close()
        })
      }
    >
      <FormField
        layout='vertical'
        label={label}
        required
        error={nameError}
      >
        <Input
          value={name}
          maxLength={255}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
    </DialogForm>
  )
}

const FileNameDialog = ({
  open,
  onOpenChange,
  onClosed,
  title,
  description,
  ...form
}: FileNameProps & {
  open: boolean
  onOpenChange: (open: boolean) => void
  onClosed?: () => void
  title: string
  description: string
}) => (
  <FormDialog
    open={open}
    onOpenChange={onOpenChange}
    onClosed={onClosed}
    size='md'
    title={title}
    description={description}
  >
    <FileNameForm
      {...form}
      close={() => onOpenChange(false)}
    />
  </FormDialog>
)

export const FileBrowserDialogs = ({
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
  bulkDeleteEntries: FileEntry[] | null
  createOpen: boolean
  deleteEntry: FileEntry | null
  onBulkDelete: (entries: FileEntry[]) => Promise<void>
  onBulkDeleteEntriesChange: (entries: FileEntry[] | null) => void
  onCreate: (name: string) => Promise<boolean>
  onCreateOpenChange: (open: boolean) => void
  onActionClosed: () => void
  onDelete: (entry: FileEntry) => Promise<boolean>
  onDeleteEntryChange: (entry: FileEntry | null) => void
  onRename: (entry: FileEntry, name: string) => Promise<boolean>
  onRenameEntryChange: (entry: FileEntry | null) => void
  renameEntry: FileEntry | null
}) => {
  const t = useTranslations('sharedUi.fileBrowser')
  const [deletePending, setDeletePending] = useState(false)
  const [bulkDeletePending, setBulkDeletePending] = useState(false)

  return (
    <>
      <FileNameDialog
        open={createOpen}
        title={t('create.title')}
        description={t('create.description')}
        label={t('create.label')}
        initialName=''
        submitLabel={t('create.title')}
        onOpenChange={onCreateOpenChange}
        onSubmit={onCreate}
      />
      <FileNameDialog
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

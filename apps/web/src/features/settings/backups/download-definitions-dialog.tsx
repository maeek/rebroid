'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import type { BackupFile } from '@/shared/contracts/backups'

type Download = (file: BackupFile, passphrase: string) => Promise<void>

const PassphraseForm = ({
  file,
  onDownload,
  onDone
}: {
  file: BackupFile
  onDownload: Download
  onDone: () => void
}) => {
  const t = useTranslations('settingsBackups.definitions')
  const tErrors = useTranslations('errors.orchestrator')
  const [passphrase, setPassphrase] = useState('')
  const { run, pending, failure } = useAction()
  const wrong = failure?.details?.messageKey === 'errors.orchestrator.backup_passphrase_wrong'
  const download = () =>
    run(
      async () => {
        await onDownload(file, passphrase)
        onDone()
      },
      { fallback: t('failedFallback') }
    )
  return (
    <DialogForm
      submitLabel={t('download')}
      pendingLabel={t('downloading')}
      pending={pending}
      submitDisabled={!passphrase}
      failure={wrong ? null : failure}
      failed={failure !== null}
      onSubmit={() => void download()}
    >
      <FormField
        label={t('passphrase')}
        layout='vertical'
        required
        error={wrong ? tErrors('backup_passphrase_wrong') : undefined}
      >
        <Input
          type='password'
          autoComplete='off'
          value={passphrase}
          onChange={event => setPassphrase(event.target.value)}
        />
      </FormField>
    </DialogForm>
  )
}

/** Asks for the passphrase of an encrypted backup, which also hides the definitions in it. */
export const DownloadDefinitionsDialog = ({
  file,
  onOpenChange,
  onDownload
}: {
  /** The backup to read, or null while the dialog is closed. */
  file: BackupFile | null
  onOpenChange: (open: boolean) => void
  onDownload: Download
}) => {
  const t = useTranslations('settingsBackups.definitions')
  const [shown, setShown] = useState(file)
  // Keeps the name while the dialog closes.
  if (file && file !== shown) setShown(file)
  return (
    <FormDialog
      open={file !== null}
      onOpenChange={onOpenChange}
      size='md'
      title={t('title')}
      description={t('description')}
    >
      {shown ? (
        <PassphraseForm
          file={shown}
          onDownload={onDownload}
          onDone={() => onOpenChange(false)}
        />
      ) : null}
    </FormDialog>
  )
}

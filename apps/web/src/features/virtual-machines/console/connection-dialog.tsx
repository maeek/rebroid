'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { saveMachineConnection } from '@/shared/ui/remote-desktop-form/machine-connections-query'
import { newRemoteDesktopDraft, type MachineLink } from '@/shared/ui/remote-desktop-form/remote-desktop-draft'
import { RemoteDesktopFields } from '@/shared/ui/remote-desktop-form/remote-desktop-fields'
import { useRemoteDesktopForm } from '@/shared/ui/remote-desktop-form/use-remote-desktop-form'

export type ConnectionFormProps = MachineLink & {
  hostId: string
  uuid: string
  reach: NonNullable<MachineLink['reach']>
}

const newConnection = { ...newRemoteDesktopDraft, protocol: 'ssh' } as const

const ConnectionForm = ({ hostId, uuid, close, ...link }: ConnectionFormProps & { close: () => void }) => {
  const t = useTranslations('virtualMachines.console.connections')
  const queryClient = useQueryClient()
  const { connection } = link
  const form = useRemoteDesktopForm({
    desktop: connection ?? undefined,
    initial: newConnection,
    link,
    save: input => saveMachineConnection(queryClient, { hostId, uuid }, input, connection?.id),
    onSaved: close
  })
  return (
    <DialogForm
      submitLabel={t(connection ? 'form.save' : 'add')}
      pendingLabel={t('form.saving')}
      pending={form.pending}
      failure={form.failure}
      failureTitle={t(connection ? 'form.changeFailed' : 'form.addFailed')}
      onSubmit={() => void form.submit()}
    >
      <RemoteDesktopFields
        draft={form.draft}
        onChange={form.change}
        invalid={form.invalid}
        access={form.access}
        accessInvalid={form.accessInvalid}
        link={link}
        disabled={form.pending}
      />
    </DialogForm>
  )
}

/** Adds a connection to a machine, or changes one. It mounts per edit, so the draft starts from what is stored then. */
export const ConnectionDialog = ({ onClosed, ...form }: ConnectionFormProps & { onClosed: () => void }) => {
  const t = useTranslations('virtualMachines.console.connections')
  const [open, setOpen] = useState(true)
  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClosed}
      size='2xl'
      title={t(form.connection ? 'form.editTitle' : 'form.addTitle')}
      description={t(form.connection ? 'form.editDescription' : 'form.addDescription')}
    >
      <ConnectionForm
        {...form}
        close={() => setOpen(false)}
      />
    </FormDialog>
  )
}

'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { sendBff } from '@/lib/http/bff'
import type { ExternalDevice } from '@/shared/contracts/external-device'

type RememberDeviceProps = {
  device: ExternalDevice
  path: string
  canAllowWorkflows: boolean
  onOpenChange: (open: boolean) => void
  onRemembered: (device: ExternalDevice) => void
}

const RememberDeviceForm = ({ device, path, canAllowWorkflows, onOpenChange, onRemembered }: RememberDeviceProps) => {
  const t = useTranslations('applications.externalDevices')
  const [workflows, setWorkflows] = useState(false)
  const { run, pending, failure } = useAction()
  const attachmentId = device.connection.attachmentId
  const remember = async () => {
    if (!attachmentId) return
    await run(
      async () => {
        const remembered = await sendBff<ExternalDevice>(path, {
          action: 'remember',
          attachmentId,
          ...(canAllowWorkflows && workflows && { unattendedConnect: true })
        })
        onRemembered(remembered)
        onOpenChange(false)
      },
      { fallback: t('serviceFallback') }
    )
  }
  return (
    <DialogForm
      cancelLabel={t('remember.cancel')}
      submitLabel={t('remember.submit')}
      pendingLabel={t('remember.pending')}
      submitDisabled={!attachmentId}
      pending={pending}
      failure={failure}
      failureTitle={t('remember.failedTitle')}
      onSubmit={() => void remember()}
    >
      {canAllowWorkflows ? (
        <FormField
          layout='horizontal'
          surface='band'
          label={t('workflowConnect.label')}
          description={t('workflowConnect.description')}
        >
          <Switch
            checked={workflows}
            disabled={pending}
            onCheckedChange={checked => setWorkflows(checked)}
          />
        </FormField>
      ) : null}
      <p className='text-sm text-foreground-muted'>{t('remember.warning', { name: device.name })}</p>
    </DialogForm>
  )
}

/**
 * Offered right after a person verifies a connection: remembering is a choice about the
 * device they just proved they hold, so it is asked once the proof succeeds.
 */
export function RememberDeviceDialog({ open, ...form }: RememberDeviceProps & { open: boolean }) {
  const t = useTranslations('applications.externalDevices')
  const { name } = form.device
  return (
    <FormDialog
      open={open}
      onOpenChange={form.onOpenChange}
      size='md'
      title={t('remember.title', { name })}
      description={t('remember.description', { name })}
    >
      <RememberDeviceForm {...form} />
    </FormDialog>
  )
}

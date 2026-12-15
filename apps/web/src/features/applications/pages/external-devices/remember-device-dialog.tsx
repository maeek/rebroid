'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import type { ExternalDevice } from '@/shared/contracts/external-device'

/**
 * Offered right after a person verifies a connection: remembering is a choice about the
 * device they just proved they hold, so it is asked once the proof succeeds.
 */
export function RememberDeviceDialog({
  device,
  path,
  open,
  canAllowWorkflows,
  onOpenChange,
  onRemembered
}: {
  device: ExternalDevice
  path: string
  open: boolean
  canAllowWorkflows: boolean
  onOpenChange: (open: boolean) => void
  onRemembered: (device: ExternalDevice) => void
}) {
  const t = useTranslations('applications.externalDevices')
  const failureText = useFailureText()
  const [workflows, setWorkflows] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<{ message: string; requestId?: string }>()
  const attachmentId = device.connection.attachmentId
  const remember = async () => {
    if (!attachmentId) return
    setPending(true)
    setFailure(undefined)
    try {
      const remembered = await sendBff<ExternalDevice>(path, {
        action: 'remember',
        attachmentId,
        ...(canAllowWorkflows && workflows && { unattendedConnect: true })
      })
      onRemembered(remembered)
      onOpenChange(false)
    } catch (cause) {
      setFailure(
        cause instanceof ActionResultError
          ? { message: cause.failure.message, requestId: cause.failure.requestId }
          : { message: failureText.message(cause, t('serviceFallback')) }
      )
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent
        className='sm:max-w-md'
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>{t('remember.title', { name: device.name })}</DialogTitle>
          <DialogDescription>{t('remember.description', { name: device.name })}</DialogDescription>
        </DialogHeader>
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
        {failure ? (
          <Notice
            tone='danger'
            live='assertive'
            title={t('remember.failedTitle')}
            description={failure.message}
            requestId={failure.requestId}
          />
        ) : null}
        <DialogActions
          cancelLabel={t('remember.cancel')}
          onCancel={() => onOpenChange(false)}
          pending={pending}
          pendingLabel={t('remember.pending')}
          disabled={!attachmentId}
          onSubmit={() => void remember()}
          submitLabel={t('remember.submit')}
        />
      </DialogContent>
    </Dialog>
  )
}

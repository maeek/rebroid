'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { getDisplayErrorMessage } from '@/lib/error-utils'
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
          : { message: getDisplayErrorMessage(cause, 'Try again when the device service is available.') }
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
          <DialogTitle>Remember {device.name}?</DialogTitle>
          <DialogDescription>
            Next time you connect, Rebroid checks a secret saved on {device.name} instead of asking for a code.
          </DialogDescription>
        </DialogHeader>
        {canAllowWorkflows ? (
          <FormField
            layout='horizontal'
            surface='band'
            label='Let workflows connect it'
            description='Schedules, webhooks and shortcuts connect it while it is offline and disconnect it afterwards.'
          >
            <Switch
              checked={workflows}
              disabled={pending}
              onCheckedChange={checked => setWorkflows(checked)}
            />
          </FormField>
        ) : null}
        <p className='text-sm text-foreground-muted'>
          Only remember devices you control. Anyone with shell access to {device.name} can read the secret.
        </p>
        {failure ? (
          <Notice
            tone='danger'
            live='assertive'
            title='Device not remembered'
            description={failure.message}
            requestId={failure.requestId}
          />
        ) : null}
        <DialogFooter>
          <Button
            variant='secondary'
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Not now
          </Button>
          <MutationButton
            pending={pending}
            pendingLabel='Remembering…'
            disabled={!attachmentId}
            onClick={() => void remember()}
          >
            Remember device
          </MutationButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

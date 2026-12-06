'use client'

import { useRef, useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { CopyButton } from '@/components/ui/copy-button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { renameWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'
export type Issued = { endpoint: WebhookEndpoint; capability: string }
export type FinalFocus = ComponentProps<typeof DialogContent>['finalFocus']
export function WebhookUrlDialog({
  url,
  continueLabel = 'Done',
  onClose,
  finalFocus
}: {
  url: string
  continueLabel?: string
  onClose: () => void
  finalFocus?: FinalFocus
}) {
  return (
    <Dialog
      open={Boolean(url)}
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Copy webhook URL</DialogTitle>
          <DialogDescription>Save this URL in your integration. Anyone with it can send an event.</DialogDescription>
        </DialogHeader>
        <code className='break-all select-all rounded-control bg-surface-band p-3'>{url}</code>
        <DialogFooter>
          <CopyButton
            value={url}
            label='Copy URL'
          />
          <Button onClick={onClose}>{continueLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export type WebhookChange = {
  label: string
  description: string
  confirm: () => Promise<void>
  disabled?: boolean
  danger?: boolean
}

export function WebhookChangeDialog({
  change,
  onDismiss,
  finalFocus,
  onClosed
}: {
  change: WebhookChange | null
  onDismiss: () => void
  finalFocus: FinalFocus
  onClosed?: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    if (!change || pending) return
    setPending(true)
    setError('')
    try {
      await change.confirm()
      onDismiss()
    } catch (failure) {
      setError(getDisplayErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <ConfirmMutationDialog
      open={change !== null}
      onOpenChange={open => {
        if (!open) onDismiss()
      }}
      onClosed={() => {
        setError('')
        onClosed?.()
      }}
      finalFocus={finalFocus}
      title={change ? change.label + '?' : ''}
      description={change?.description}
      confirmLabel={change?.label ?? ''}
      pendingLabel='Saving…'
      pending={pending}
      error={error}
      tone={change?.danger ? 'danger' : 'warning'}
      onConfirm={() => void confirm()}
    />
  )
}

export function RenameWebhookDialog({
  endpoint,
  onClosed,
  finalFocus
}: {
  endpoint: Pick<WebhookEndpoint, 'id' | 'name'>
  onClosed: () => void
  finalFocus: FinalFocus
}) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(true)
  const [name, setName] = useState(endpoint.name)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    if (!name.trim() || pending) return
    setPending(true)
    setError('')
    try {
      unwrapActionResult(await renameWebhookAction(endpoint.id, name.trim()))
      setOpen(false)
      router.refresh()
    } catch (failure) {
      setError(getDisplayErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!pending) setOpen(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) onClosed()
      }}
    >
      <DialogContent
        initialFocus={inputRef}
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle>Rename webhook</DialogTitle>
          <DialogDescription>Choose a new name for “{endpoint.name}”.</DialogDescription>
        </DialogHeader>
        <form
          className='grid gap-4'
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          <FormField
            layout='vertical'
            label='Name'
            required
          >
            <Input
              name='name'
              ref={inputRef}
              required
              maxLength={100}
              autoComplete='off'
              value={name}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setName(event.target.value)}
            />
          </FormField>
          {error && (
            <p
              className='text-sm text-danger'
              role='alert'
            >
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type='button'
              variant='secondary'
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <MutationButton
              type='submit'
              disabled={!name.trim() || name.trim() === endpoint.name}
              pending={pending}
              pendingLabel='Saving…'
            >
              Save name
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

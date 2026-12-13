'use client'

import { useRef, useState } from 'react'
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
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type { ActionError } from '@/shared/actions/action-result'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

/** Mounted per gateway, so the draft starts from that gateway's name. */
export const RenameEgressGatewayDialog = ({
  gateway,
  api,
  onRenamed,
  onClosed
}: {
  gateway: EgressGateway
  api: Pick<EgressGatewaysApi, 'rename'>
  onRenamed: (gateway: EgressGateway) => void
  onClosed: () => void
}) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(true)
  const [name, setName] = useState(gateway.name)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const trimmed = name.trim()

  const submit = async () => {
    if (!trimmed || trimmed === gateway.name || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await api.rename(gateway.id, trimmed)
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      onRenamed(result.data)
      setOpen(false)
    } finally {
      setPending(false)
    }
  }

  const nameError = failure?.fieldErrors?.name?.[0]
  return (
    <Dialog
      modal
      open={open}
      onOpenChange={next => {
        if (!pending) setOpen(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) onClosed()
      }}
    >
      <DialogContent initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>Rename {gateway.name}</DialogTitle>
          <DialogDescription>Devices keep using this gateway. Only the name people see changes.</DialogDescription>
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
            error={nameError}
          >
            <Input
              ref={inputRef}
              name='name'
              required
              maxLength={64}
              autoComplete='off'
              value={name}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setName(event.target.value)}
            />
          </FormField>
          {failure && !nameError ? (
            <Notice
              tone='danger'
              title={failure.message}
            />
          ) : null}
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
              disabled={!trimmed || trimmed === gateway.name}
              pending={pending}
              pendingLabel='Saving…'
            >
              Save
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

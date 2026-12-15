'use client'

import { useRef, useState } from 'react'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { EgressContainerPicker, useEgressCandidates } from '@/shared/ui/network/egress-container-picker'
import { KeepAttachedField } from './keep-attached-field'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type { ActionError } from '@/shared/actions/action-result'
import type { EgressGateway, UpdateEgressGatewayInput } from '@/shared/contracts/egress-gateways'

const moveDescription = (gateway: EgressGateway, containerName: string) => {
  const move = `Rebroid detaches ${gateway.containerName} and attaches ${containerName} with the same address.`
  if (!gateway.deviceCount) return `${move} No device uses this gateway now.`
  const devices = gateway.deviceCount === 1 ? 'Its device has' : `Its ${gateway.deviceCount} devices have`
  return `${move} ${devices} no internet until ${containerName} connects; they never fall back to a direct route.`
}

/** Mounted per gateway, so the draft starts from that gateway's name and container. */
export const EditEgressGatewayDialog = ({
  gateway,
  api,
  canMove,
  onSaved,
  onClosed
}: {
  gateway: EgressGateway
  api: Pick<EgressGatewaysApi, 'update' | 'candidates'>
  /** Whether the host can route, so the gateway can move to another container. */
  canMove: boolean
  onSaved: (gateway: EgressGateway) => void
  onClosed: () => void
}) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(true)
  const [name, setName] = useState(gateway.name)
  const [containerName, setContainerName] = useState(gateway.containerName)
  const [keepAttached, setKeepAttached] = useState(gateway.keepAttached)
  const candidates = useEgressCandidates(api, open && canMove)
  const [pending, setPending] = useState(false)
  const [confirmingMove, setConfirmingMove] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const trimmed = name.trim()
  const changes: UpdateEgressGatewayInput = {
    ...(trimmed && trimmed !== gateway.name ? { name: trimmed } : {}),
    ...(containerName !== gateway.containerName ? { containerName } : {}),
    ...(keepAttached !== gateway.keepAttached ? { keepAttached } : {})
  }
  const stillDetached = changes.keepAttached === true && gateway.problem === 'route-conflict'
  const moving = changes.containerName !== undefined
  const changed = Object.keys(changes).length > 0

  const save = async () => {
    if (!trimmed || !changed || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await api.update(gateway.id, changes)
      if (!result.ok) {
        setFailure(result.error)
        // A field error belongs next to its field in the form.
        if (result.error.fieldErrors) setConfirmingMove(false)
        return
      }
      onSaved(result.data)
      setConfirmingMove(false)
      setOpen(false)
    } finally {
      setPending(false)
    }
  }

  // Moving cuts the gateway's devices off until the new container connects, so it asks first.
  const submit = () => {
    if (!trimmed || !changed || pending) return
    if (moving) setConfirmingMove(true)
    else void save()
  }

  const nameError = failure?.fieldErrors?.name?.[0]
  const containerError = failure?.fieldErrors?.containerName?.[0]
  const generalError = failure && !nameError && !containerError ? failure : null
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
      <DialogContent
        initialFocus={inputRef}
        className='sm:max-w-xl'
      >
        <DialogHeader>
          <DialogTitle>Edit {gateway.name}</DialogTitle>
          <DialogDescription>Devices keep using this gateway under its new name or container.</DialogDescription>
        </DialogHeader>
        <form
          className='grid gap-4'
          onSubmit={event => {
            event.preventDefault()
            submit()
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
          {canMove ? (
            <EgressContainerPicker
              candidates={candidates}
              value={containerName}
              current={{ name: gateway.containerName, id: gateway.containerId }}
              onValueChange={setContainerName}
              description='The VPN container this gateway sends traffic through. Type to search by name, image or ID.'
              error={containerError}
              disabled={pending}
              emptyHint='No other running container can take over this gateway. Start the new VPN container, then open this form again.'
            />
          ) : null}
          <KeepAttachedField
            gateway={gateway}
            checked={keepAttached}
            disabled={pending}
            onCheckedChange={setKeepAttached}
          />
          {stillDetached ? (
            <Notice
              tone='info'
              title={`Saving does not attach ${gateway.containerName}`}
              description={
                'Saving restarts nothing. Keep attached applies the next time the container is recreated or restarted. ' +
                'To attach it now, choose Attach for me instead.'
              }
            />
          ) : null}
          {generalError ? (
            <Notice
              tone='danger'
              title={generalError.message}
              requestId={generalError.requestId}
            />
          ) : null}
          <DialogActions
            onCancel={() => setOpen(false)}
            disabled={!trimmed || !changed}
            pending={pending && !confirmingMove}
            pendingLabel='Saving…'
            submitLabel={moving ? 'Move gateway' : 'Save'}
          />
        </form>
        <ConfirmMutationDialog
          open={confirmingMove}
          tone='warning'
          title={`Move ${gateway.name} to ${containerName}?`}
          description={moveDescription(gateway, containerName)}
          confirmLabel='Move gateway'
          pending={pending}
          pendingLabel='Moving…'
          error={confirmingMove && generalError ? generalError.message : undefined}
          onConfirm={() => void save()}
          onOpenChange={setConfirmingMove}
        />
      </DialogContent>
    </Dialog>
  )
}

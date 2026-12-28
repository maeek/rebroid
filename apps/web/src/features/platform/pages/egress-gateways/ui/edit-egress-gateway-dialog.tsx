'use client'

import { useRef, useState, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { EgressContainerPicker, useEgressCandidates } from '@/shared/ui/network/egress-container-picker'
import { KeepAttachedField } from './keep-attached-field'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type { EgressGateway, UpdateEgressGatewayInput } from '@/shared/contracts/egress-gateways'

type EditEgressGatewayProps = {
  gateway: EgressGateway
  api: Pick<EgressGatewaysApi, 'update' | 'candidates'>
  /** Whether the host can route, so the gateway can move to another container. */
  canMove: boolean
  onSaved: (gateway: EgressGateway) => void
}

const EditEgressGatewayForm = ({
  gateway,
  api,
  canMove,
  nameRef,
  onSaved,
  close
}: EditEgressGatewayProps & { nameRef: Ref<HTMLInputElement>; close: () => void }) => {
  const t = useTranslations('platformEgressGateways')
  const [name, setName] = useState(gateway.name)
  const [containerName, setContainerName] = useState(gateway.containerName)
  const [keepAttached, setKeepAttached] = useState(gateway.keepAttached)
  const candidates = useEgressCandidates(api, canMove)
  const [confirmingMove, setConfirmingMove] = useState(false)
  const { run, pending, failure } = useAction()
  const trimmed = name.trim()
  const changes: UpdateEgressGatewayInput = {
    ...(trimmed && trimmed !== gateway.name ? { name: trimmed } : {}),
    ...(containerName !== gateway.containerName ? { containerName } : {}),
    ...(keepAttached !== gateway.keepAttached ? { keepAttached } : {})
  }
  const stillDetached = changes.keepAttached === true && gateway.problem === 'route-conflict'
  const moving = changes.containerName !== undefined
  const changed = Object.keys(changes).length > 0

  const save = () =>
    run(async () => {
      const result = await api.update(gateway.id, changes)
      // A field error belongs next to its field in the form.
      if (result.ok || result.error.fieldErrors) setConfirmingMove(false)
      onSaved(unwrapActionResult(result))
      close()
    })

  // Moving cuts the gateway's devices off until the new container connects, so it asks first.
  const submit = () => {
    if (!trimmed || !changed) return
    if (moving) setConfirmingMove(true)
    else void save()
  }

  const fieldErrors = failure?.details?.fieldErrors
  const nameError = fieldErrors?.name?.[0]
  const containerError = fieldErrors?.containerName?.[0]
  const generalFailure = nameError || containerError ? null : failure
  return (
    <>
      <DialogForm
        browserValidation
        submitLabel={moving ? t('actions.moveGateway') : t('actions.save')}
        pendingLabel={t('actions.saving')}
        pending={pending}
        submitDisabled={!trimmed || !changed}
        // The confirmation shows it while it is open, and keeps the focus.
        failure={confirmingMove ? null : generalFailure}
        onSubmit={submit}
      >
        <FormField
          layout='vertical'
          label={t('edit.name')}
          required
          error={nameError}
        >
          <Input
            ref={nameRef}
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
            description={t('edit.containerDescription')}
            error={containerError}
            disabled={pending}
            emptyHint={t('edit.emptyHint')}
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
            title={t('edit.stillDetachedTitle', { container: gateway.containerName })}
            description={t('edit.stillDetachedDescription')}
          />
        ) : null}
      </DialogForm>
      <ConfirmMutationDialog
        open={confirmingMove}
        tone='warning'
        title={t('edit.moveTitle', { name: gateway.name, container: containerName })}
        description={t('edit.moveDescription', {
          from: gateway.containerName,
          to: containerName,
          count: gateway.deviceCount
        })}
        confirmLabel={t('actions.moveGateway')}
        pending={pending}
        pendingLabel={t('edit.moving')}
        error={generalFailure?.message}
        onConfirm={() => void save()}
        onOpenChange={setConfirmingMove}
      />
    </>
  )
}

/** Mounted per gateway, so the draft starts from that gateway's name and container. */
export const EditEgressGatewayDialog = ({ onClosed, ...form }: EditEgressGatewayProps & { onClosed: () => void }) => {
  const t = useTranslations('platformEgressGateways')
  const nameRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(true)
  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClosed}
      size='xl'
      title={t('edit.title', { name: form.gateway.name })}
      description={t('edit.description')}
      initialFocus={nameRef}
    >
      <EditEgressGatewayForm
        {...form}
        nameRef={nameRef}
        close={() => setOpen(false)}
      />
    </FormDialog>
  )
}

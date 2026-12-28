'use client'

import { useRef, useState, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { unwrapActionResult, type ActionResult } from '@/shared/actions/action-result'
import { EgressContainerPicker, useEgressCandidates, type EgressCandidatesApi } from './egress-container-picker'
import type { CreateEgressGatewayInput, EgressGateway } from '@/shared/contracts/egress-gateways'

/** What adding a gateway asks of the server: the containers it can use, and the create itself. */
export type EgressGatewayCreateApi = EgressCandidatesApi & {
  create: (input: CreateEgressGatewayInput) => Promise<ActionResult<EgressGateway>>
}

type AddEgressGatewayProps = {
  api: EgressGatewayCreateApi
  onCreated: (gateway: EgressGateway) => void
}

const AddEgressGatewayForm = ({
  api,
  nameRef,
  onCreated,
  close
}: AddEgressGatewayProps & { nameRef: Ref<HTMLInputElement>; close: () => void }) => {
  const t = useTranslations('sharedUi.egressGateway')
  const [name, setName] = useState('')
  const [containerName, setContainerName] = useState('')
  const candidates = useEgressCandidates(api, true)
  const { run, pending, failure } = useAction()

  const submit = async () => {
    if (!name.trim() || !containerName) return
    await run(async () => {
      onCreated(unwrapActionResult(await api.create({ name: name.trim(), containerName })))
      close()
    })
  }

  const fieldErrors = failure?.details?.fieldErrors
  const nameError = fieldErrors?.name?.[0]
  const containerError = fieldErrors?.containerName?.[0]

  return (
    <DialogForm
      browserValidation
      submitLabel={t('add')}
      pendingLabel={t('adding')}
      pending={pending}
      submitDisabled={!name.trim() || !containerName}
      failure={nameError || containerError ? null : failure}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('name')}
        required
        description={t('nameHint')}
        error={nameError}
      >
        <Input
          ref={nameRef}
          name='name'
          required
          maxLength={64}
          autoComplete='off'
          placeholder={t('namePlaceholder')}
          value={name}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <EgressContainerPicker
        candidates={candidates}
        value={containerName}
        onValueChange={setContainerName}
        description={t('containerHint')}
        error={containerError}
        disabled={pending}
        emptyHint={t('containerEmpty')}
      />
      <Notice
        tone='info'
        title={t('changesTitle')}
        description={t('changesDescription')}
      />
    </DialogForm>
  )
}

/**
 * Adds a gateway on a running VPN container. Used on the Egress gateways page and wherever a gateway is chosen, so
 * an administrator can add one without leaving the form they are in.
 */
export const AddEgressGatewayDialog = ({
  open,
  onOpenChange,
  ...form
}: AddEgressGatewayProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('sharedUi.egressGateway')
  const nameRef = useRef<HTMLInputElement>(null)
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      size='xl'
      title={t('title')}
      description={t('description')}
      initialFocus={nameRef}
    >
      <AddEgressGatewayForm
        {...form}
        nameRef={nameRef}
        close={() => onOpenChange(false)}
      />
    </FormDialog>
  )
}

'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { EgressContainerPicker, useEgressCandidates, type EgressCandidatesApi } from './egress-container-picker'
import type { ActionError, ActionResult } from '@/shared/actions/action-result'
import type { CreateEgressGatewayInput, EgressGateway } from '@/shared/contracts/egress-gateways'

/** What adding a gateway asks of the server: the containers it can use, and the create itself. */
export type EgressGatewayCreateApi = EgressCandidatesApi & {
  create: (input: CreateEgressGatewayInput) => Promise<ActionResult<EgressGateway>>
}

/**
 * Adds a gateway on a running VPN container. Used on the Egress gateways page and wherever a gateway is chosen, so
 * an administrator can add one without leaving the form they are in.
 */
export const AddEgressGatewayDialog = ({
  open,
  api,
  onOpenChange,
  onCreated
}: {
  open: boolean
  api: EgressGatewayCreateApi
  onOpenChange: (open: boolean) => void
  onCreated: (gateway: EgressGateway) => void
}) => {
  const t = useTranslations('sharedUi.egressGateway')
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [containerName, setContainerName] = useState('')
  const candidates = useEgressCandidates(api, open)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)

  const reset = () => {
    setName('')
    setContainerName('')
    setFailure(null)
  }

  const submit = async () => {
    if (!name.trim() || !containerName || pending) return
    setPending(true)
    setFailure(null)
    try {
      const result = await api.create({ name: name.trim(), containerName })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      onCreated(result.data)
      onOpenChange(false)
    } finally {
      setPending(false)
    }
  }

  const nameError = failure?.fieldErrors?.name?.[0]
  const containerError = failure?.fieldErrors?.containerName?.[0]
  const generalError = failure && !nameError && !containerError ? failure : null

  return (
    <Dialog
      modal
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) reset()
      }}
    >
      <DialogContent
        initialFocus={nameRef}
        className='sm:max-w-xl'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form
          className='grid gap-4'
          onSubmit={event => {
            // A dialog opened from inside another form must not submit that form too.
            event.stopPropagation()
            event.preventDefault()
            void submit()
          }}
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
            emptyHint={t('containerEmpty')}
          />
          <Notice
            tone='info'
            title={t('changesTitle')}
            description={t('changesDescription')}
          />
          {generalError ? (
            <Notice
              tone='danger'
              title={generalError.message}
              requestId={generalError.requestId}
            />
          ) : null}
          <DialogActions
            onCancel={() => onOpenChange(false)}
            disabled={!name.trim() || !containerName}
            pending={pending}
            pendingLabel={t('adding')}
            submitLabel={t('add')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}

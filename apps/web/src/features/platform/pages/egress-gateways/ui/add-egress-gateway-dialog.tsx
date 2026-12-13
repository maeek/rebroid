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
import { EgressContainerPicker, useEgressCandidates } from './egress-container-picker'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type { ActionError } from '@/shared/actions/action-result'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

export const AddEgressGatewayDialog = ({
  open,
  api,
  onOpenChange,
  onCreated
}: {
  open: boolean
  api: Pick<EgressGatewaysApi, 'candidates' | 'create'>
  onOpenChange: (open: boolean) => void
  onCreated: (gateway: EgressGateway) => void
}) => {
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
  const generalError = failure && !nameError && !containerError ? failure.message : null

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
          <DialogTitle>Add egress gateway</DialogTitle>
          <DialogDescription>
            Point a gateway at a VPN container you already run. Devices you route through it share its exit IP.
          </DialogDescription>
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
            description='Shown wherever people choose a gateway for a device.'
            error={nameError}
          >
            <Input
              ref={nameRef}
              name='name'
              required
              maxLength={64}
              autoComplete='off'
              placeholder='Sweden VPN'
              value={name}
              onChange={event => setName(event.target.value)}
            />
          </FormField>
          <EgressContainerPicker
            candidates={candidates}
            value={containerName}
            onValueChange={setContainerName}
            description='A running container that is not part of Rebroid. Type to search by name, image or ID.'
            error={containerError}
            emptyHint="Start your VPN container, then open this form again. Rebroid's own containers and containers that already back a gateway are not listed."
          />
          <Notice
            tone='info'
            title='Rebroid changes this container'
            description='It attaches the container to a new egress network and adds a small router to its network namespace. The router only forwards device traffic and has no access to your files or secrets. An OpenVPN container with its tunnel up may refuse the network; the gateway then shows how to declare it in your compose file.'
          />
          {generalError ? (
            <Notice
              tone='danger'
              title={generalError}
            />
          ) : null}
          <DialogFooter>
            <Button
              type='button'
              variant='secondary'
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <MutationButton
              type='submit'
              disabled={!name.trim() || !containerName}
              pending={pending}
              pendingLabel='Adding…'
            >
              Add gateway
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

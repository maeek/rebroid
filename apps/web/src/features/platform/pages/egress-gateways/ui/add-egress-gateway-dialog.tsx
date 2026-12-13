'use client'

import { useEffect, useRef, useState } from 'react'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type { ActionError } from '@/shared/actions/action-result'
import type { EgressGateway, EgressGatewayCandidate } from '@/shared/contracts/egress-gateways'

type Candidates =
  | { status: 'loading' }
  | { status: 'ready'; containers: EgressGatewayCandidate[] }
  | {
      status: 'failed'
      message: string
    }

const ContainerOptions = ({ candidates }: { candidates: Candidates }) => {
  if (candidates.status === 'failed')
    return (
      <Notice
        tone='danger'
        title='Could not list running containers'
        description={candidates.message}
      />
    )
  if (candidates.status === 'ready' && candidates.containers.length === 0)
    return (
      <Notice
        tone='warning'
        title='No running containers to choose'
        description="Start your VPN container, then open this form again. Rebroid's own containers and containers that already back a gateway are not listed."
      />
    )
  return null
}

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
  const [candidates, setCandidates] = useState<Candidates>({ status: 'loading' })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)

  useEffect(() => {
    if (!open) return
    let current = true
    void api.candidates().then(result => {
      if (!current) return
      setCandidates(
        result.ok
          ? { status: 'ready', containers: result.data.containers }
          : { status: 'failed', message: result.error.message }
      )
    })
    return () => {
      current = false
    }
  }, [api, open])

  const reset = () => {
    setName('')
    setContainerName('')
    setCandidates({ status: 'loading' })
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

  const containers = candidates.status === 'ready' ? candidates.containers : []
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
          <FormField
            layout='vertical'
            label='Container'
            required
            description='A running container that is not part of Rebroid.'
            error={containerError}
          >
            <Select
              value={containerName}
              disabled={candidates.status !== 'ready' || containers.length === 0}
              onValueChange={setContainerName}
            >
              <SelectTrigger className='w-full'>
                <SelectValue
                  placeholder={candidates.status === 'loading' ? 'Loading containers…' : 'Choose a container'}
                />
              </SelectTrigger>
              <SelectContent>
                {containers.map(container => (
                  <SelectItem
                    key={container.id}
                    value={container.name}
                    label={container.name}
                  >
                    <span className='grid min-w-0'>
                      <span className='truncate'>{container.name}</span>
                      <span className='truncate text-xs text-foreground-muted'>{container.image}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <ContainerOptions candidates={candidates} />
          <Notice
            tone='info'
            title='Rebroid changes this container'
            description='It attaches the container to a new egress network and adds a small router to its network namespace. The router only forwards device traffic and has no access to your files or secrets.'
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

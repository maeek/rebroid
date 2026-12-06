'use client'

import { useState, type ReactNode } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import type { ShortcutOptions } from '@/shared/contracts/workflow-shortcut'

export function RunWorkflowOnDevice({
  workflow,
  disabled,
  open: controlledOpen,
  onOpenChange,
  label = 'Run on device…',
  onNavigate
}: {
  workflow: { id: string; name: string }
  open?: boolean
  onOpenChange?: (open: boolean) => void
  label?: string
  disabled?: boolean
  onNavigate?: (href: string) => void
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          variant='secondary'
          className='max-lg:min-h-11'
          data-workflow-run-on-device=''
          disabled={disabled}
        >
          <IconPlayerPlay
            aria-hidden
            className='size-4'
          />
          {label}
        </Button>
      </DialogTrigger>
      <WorkflowDevicePicker
        workflow={workflow}
        close={() => setOpen(false)}
        onNavigate={onNavigate}
      />
    </Dialog>
  )
}

export function WorkflowDevicePicker({
  workflow,
  close,
  onNavigate
}: {
  workflow: { id: string; name: string }
  close: () => void
  onNavigate?: (href: string) => void
}) {
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Run on device</DialogTitle>
        <DialogDescription>
          Choose where to run “{workflow.name}”. You can review its inputs before starting.
        </DialogDescription>
      </DialogHeader>
      <WorkflowDeviceChoices
        workflowId={workflow.id}
        close={close}
        onNavigate={onNavigate}
      />
    </DialogContent>
  )
}

function WorkflowDeviceChoices({
  workflowId,
  close,
  onNavigate
}: {
  workflowId: string
  close: () => void
  onNavigate?: (href: string) => void
}) {
  const router = useRouter()
  const [choice, setChoice] = useState('')
  const options = useQuery({
    queryKey: ['workflow-run-targets', workflowId],
    queryFn: ({ signal }) => getBff<ShortcutOptions>('/api/bff/shortcuts/options?scope=all', signal),
    staleTime: 0,
    gcTime: 0,
    retry: false
  })
  const targets = options.data?.targets ?? []
  const target = targets.find(item => item.kind + ':' + item.id === choice)
  const runnable = options.data?.workflows.some(item => item.id === workflowId)
  const navigate = (href: string) => {
    close()
    afterClosingBackEntry(() => (onNavigate ?? router.push)(href))
  }
  const continueToDevice = () => {
    if (!target || !runnable || options.isFetching || options.error) return
    const deviceHref = target.kind === 'managed' ? appResourceHref : externalDeviceHref
    navigate(deviceHref(target.id, 'workflows') + '&' + new URLSearchParams({ launchWorkflow: workflowId }).toString())
  }
  let field: ReactNode
  if (options.error) {
    field = (
      <Notice
        tone='warning'
        title='Could not load devices'
        description={getDisplayErrorMessage(options.error)}
      >
        <Button
          type='button'
          variant='outline'
          onClick={() => void options.refetch()}
        >
          Retry
        </Button>
      </Notice>
    )
  } else if (options.isPending) {
    field = <p role='status'>Loading devices…</p>
  } else if (!runnable) {
    field = <Notice>This workflow is no longer available to run.</Notice>
  } else if (!targets.length) {
    field = (
      <Notice
        title='No devices available'
        description='You need a target you own before starting this workflow.'
      >
        <Button
          type='button'
          variant='outline'
          onClick={() => navigate('/devices?source=managed')}
        >
          {inventoryLabels.managed}
        </Button>
        {options.data?.canBrowseExternal && (
          <Button
            type='button'
            variant='outline'
            onClick={() => navigate('/devices?source=external')}
          >
            {inventoryLabels.external}
          </Button>
        )}
      </Notice>
    )
  } else {
    field = (
      <FormField
        layout='vertical'
        label='Target device'
        required
      >
        <SingleSelectCombobox
          value={choice}
          onValueChange={setChoice}
          placeholder='Choose a target'
          options={targets.map(item => ({
            value: item.kind + ':' + item.id,
            Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
            label: item.name,
            description: item.description ?? item.id,
            group: item.kind === 'managed' ? inventoryLabels.managed : inventoryLabels.external
          }))}
        />
      </FormField>
    )
  }
  return (
    <>
      {field}
      <DialogFooter>
        <DialogClose asChild>
          <Button
            type='button'
            variant='secondary'
          >
            Cancel
          </Button>
        </DialogClose>
        <Button
          type='button'
          disabled={!target || !runnable || options.isFetching || !!options.error}
          onClick={continueToDevice}
        >
          Review run
        </Button>
      </DialogFooter>
    </>
  )
}

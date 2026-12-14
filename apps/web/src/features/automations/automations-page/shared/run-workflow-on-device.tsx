'use client'

import { useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { useWorkflowTargetOptions, WorkflowTargetField, workflowTargetChoice } from './workflow-target-field'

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
  const options = useWorkflowTargetOptions(['workflow-run-targets', workflowId])
  const targets = options.data?.targets ?? []
  const target = targets.find(item => workflowTargetChoice(item) === choice)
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
  return (
    <>
      <WorkflowTargetField
        options={options}
        value={choice}
        onValueChange={setChoice}
        label='Target device'
        placeholder='Choose a target'
        unavailable={runnable ? null : <Notice>This workflow is no longer available to run.</Notice>}
        empty={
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
        }
      />
      <DialogActions
        submitLabel='Review run'
        disabled={!target || !runnable || options.isFetching || !!options.error}
        onSubmit={continueToDevice}
      />
    </>
  )
}

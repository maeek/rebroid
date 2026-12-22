'use client'

import { useRef, useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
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
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { runOnVirtualMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowMachineKey, workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { canRunOnMachine, useWorkflowRunTargets, WorkflowTargetField } from './workflow-target-field'
import type { WorkflowRunMachine } from '@/shared/contracts/automation'
import type { Route } from 'next'

const deviceWorkflowsHref = { managed: appResourceHref, external: externalDeviceHref }

export function RunWorkflowOnDevice({
  workflow,
  disabled,
  open: controlledOpen,
  onOpenChange,
  label,
  onNavigate
}: {
  workflow: { id: string; name: string }
  open?: boolean
  onOpenChange?: (open: boolean) => void
  label?: string
  disabled?: boolean
  onNavigate?: (href: Route) => void
}) {
  const t = useTranslations('automationWorkflows.runOnDevice')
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
          {label ?? t('button')}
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
  onNavigate?: (href: Route) => void
}) {
  const t = useTranslations('automationWorkflows.runOnDevice')
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{t('description', { name: workflow.name })}</DialogDescription>
      </DialogHeader>
      <WorkflowMachineChoices
        workflowId={workflow.id}
        close={close}
        onNavigate={onNavigate}
      />
    </DialogContent>
  )
}

function WorkflowMachineChoices({
  workflowId,
  close,
  onNavigate
}: {
  workflowId: string
  close: () => void
  onNavigate?: (href: Route) => void
}) {
  const t = useTranslations('automationWorkflows')
  const router = useRouter()
  const failureText = useFailureText()
  const [choice, setChoice] = useState('')
  const [running, setRunning] = useState(false)
  const pending = useRef(false)
  const options = useWorkflowRunTargets(['workflow-run-targets', workflowId])
  const workflow = options.data?.workflows.find(item => item.id === workflowId)
  const type = workflow && workflowMachineType(workflow)
  const inputs = useManualRunInputs(workflow)
  const target = options.data?.targets.find(
    machine => workflowMachineKey(machine) === choice && canRunOnMachine(machine, type)
  )
  const ready = target && workflow && !options.isFetching && !options.error
  const navigate = (href: Route) => {
    close()
    afterClosingBackEntry(() => (onNavigate ?? router.push)(href))
  }
  const run = async (machine: Extract<WorkflowRunMachine, { kind: 'virtual-machine' }>) => {
    if (pending.current) return
    pending.current = true
    setRunning(true)
    try {
      const result = unwrapActionResult(
        await runOnVirtualMachineAction(workflowId, {
          target: { kind: machine.kind, hostId: machine.hostId, uuid: machine.id },
          ...inputs.payload
        })
      )
      if ('staleInputs' in result) {
        inputs.setValues({})
        toast({ title: t('testRun.runFailed'), description: t('testRun.staleInputs'), variant: 'danger' })
        await options.refetch()
        return
      }
      navigate(workflowTraceHref(workflowId, result.id))
    } catch (error) {
      toast({
        title: t('testRun.runFailed'),
        ...failureText.toastFields(error, t('testRun.runFailedFallback')),
        variant: 'danger'
      })
    } finally {
      pending.current = false
      setRunning(false)
    }
  }
  // Before a choice the button says what every machine this workflow runs on has in common.
  const runsFromHere = target ? target.kind === 'virtual-machine' : type === 'virtual-machine'
  const submit = () => {
    if (!ready) return
    // A device has its own run form, with its profile and start options.
    if (target.kind === 'virtual-machine') void run(target)
    else navigate(deviceWorkflowsHref[target.kind](target.id, 'workflows', { launchWorkflow: workflowId }))
  }
  return (
    <>
      <WorkflowTargetField
        options={options}
        type={type}
        value={target ? choice : ''}
        onValueChange={setChoice}
        unavailable={workflow ? null : <Notice>{t('runOnDevice.unavailable')}</Notice>}
        empty={
          <Notice
            title={t('targetField.emptyTitle', { type: type ?? 'android' })}
            description={t('targetField.emptyDescription')}
          >
            <Button
              type='button'
              variant='outline'
              onClick={() => navigate(pagePath('/machines'))}
            >
              {t('targetField.openMachines')}
            </Button>
          </Notice>
        }
      />
      {target?.kind === 'virtual-machine' ? (
        <WorkflowRunInputs
          inputs={workflow?.inputs}
          configuredSecrets={workflow?.configuredSecrets}
          values={inputs.values}
          onChange={inputs.setValues}
        />
      ) : null}
      <DialogActions
        submitLabel={runsFromHere ? t('testRun.run') : t('runOnDevice.review')}
        disabled={!ready || running}
        onSubmit={submit}
      />
    </>
  )
}

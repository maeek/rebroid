'use client'

import { useRef, useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import {
  isDevice,
  machineTarget,
  workflowMachineKey,
  workflowMachineType
} from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import {
  canRunOnMachine,
  NoMachines,
  useWorkflowRunTargets,
  WorkflowTargetField
} from '@/shared/ui/automation/workflow-target-field'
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
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
    >
      <ResponsiveDialogTrigger asChild>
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
      </ResponsiveDialogTrigger>
      <WorkflowDevicePicker
        workflow={workflow}
        close={() => setOpen(false)}
        onNavigate={onNavigate}
      />
    </ResponsiveDialog>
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
    <ResponsiveDialogContent drawerClassName='max-h-[92dvh]'>
      <ResponsiveDialogBody>
        <DialogHeader>
          <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{t('description', { name: workflow.name })}</ResponsiveDialogDescription>
        </DialogHeader>
        <WorkflowMachineChoices
          workflowId={workflow.id}
          close={close}
          onNavigate={onNavigate}
        />
      </ResponsiveDialogBody>
    </ResponsiveDialogContent>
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
  const options = useWorkflowRunTargets({ workflow: workflowId })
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
  const run = async (machine: Exclude<WorkflowRunMachine, { kind: 'managed' | 'external' }>) => {
    if (pending.current) return
    pending.current = true
    setRunning(true)
    try {
      const result = unwrapActionResult(
        await runOnMachineAction(workflowId, {
          target: machineTarget(machine),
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
  const runsFromHere = target ? !isDevice(target) : type !== undefined && type !== 'android'
  const submit = () => {
    if (!ready) return
    // A device has its own run form, with its profile and start options.
    if (isDevice(target))
      navigate(deviceWorkflowsHref[target.kind](target.id, 'workflows', { launchWorkflow: workflowId }))
    else void run(target)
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
          <NoMachines type={type}>
            <Button
              type='button'
              variant='outline'
              onClick={() => navigate(pagePath(type === 'docker' ? '/admin/docker/containers' : '/machines'))}
            >
              {type === 'docker' ? t('targetField.openContainers') : t('targetField.openMachines')}
            </Button>
          </NoMachines>
        }
      />
      {target && !isDevice(target) ? (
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

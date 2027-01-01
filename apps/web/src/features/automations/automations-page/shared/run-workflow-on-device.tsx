'use client'

import { useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Hint } from '@/components/ui/hint'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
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
import { hasPickedObjects } from '@/shared/ui/automation/resource-input-field'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { useStartWorkflowRun } from '@/shared/ui/automation/use-start-workflow-run'
import { WorkflowRunFields } from '@/shared/ui/automation/workflow-run-inputs'
import {
  canRunOnMachine,
  NoMachines,
  useWorkflowRunTargets,
  WorkflowTargetField
} from '@/shared/ui/automation/workflow-target-field'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import type { WorkflowRunMachine } from '@/shared/contracts/automation'
import type { Route } from 'next'

const deviceWorkflowsHref = { managed: appResourceHref, external: externalDeviceHref }

export function RunWorkflowOnDevice({ workflow }: { workflow: { id: string; name: string } }) {
  const t = useTranslations('automationWorkflows.runOnDevice')
  const [open, setOpen] = useState(false)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
    >
      <PageBarAction
        place='test'
        icon={IconPlayerPlay}
        label={t('button')}
        onClick={() => setOpen(true)}
      >
        <ResponsiveDialogTrigger asChild>
          <Button
            type='button'
            variant='secondary'
            className='max-lg:min-h-11'
            data-workflow-run-on-device=''
          >
            <IconPlayerPlay
              aria-hidden
              className='size-4'
            />
            {t('button')}
          </Button>
        </ResponsiveDialogTrigger>
      </PageBarAction>
      <WorkflowDevicePicker
        workflow={workflow}
        close={() => setOpen(false)}
      />
    </ResponsiveDialog>
  )
}

export function WorkflowDevicePicker({
  workflow,
  close
}: {
  workflow: { id: string; name: string }
  close: () => void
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
        />
      </ResponsiveDialogBody>
    </ResponsiveDialogContent>
  )
}

function WorkflowMachineChoices({ workflowId, close }: { workflowId: string; close: () => void }) {
  const t = useTranslations('automationWorkflows')
  const router = useRouter()
  const [choice, setChoice] = useState('')
  const { start, pending: running } = useStartWorkflowRun()
  const options = useWorkflowRunTargets({ workflow: workflowId })
  const workflow = options.data?.workflows.find(item => item.id === workflowId)
  const type = workflow && workflowMachineType(workflow)
  const inputs = useManualRunInputs(workflow)
  const target = options.data?.targets.find(
    machine => workflowMachineKey(machine) === choice && canRunOnMachine(machine, type)
  )
  const withoutMachine = type === null
  const ready =
    (withoutMachine || target) &&
    workflow &&
    !options.isFetching &&
    !options.error &&
    (target && isDevice(target) ? true : hasPickedObjects(workflow.resourceInputs, inputs.values))
  const navigate = (href: Route) => {
    close()
    afterClosingBackEntry(() => router.push(href))
  }
  const run = (machine?: Exclude<WorkflowRunMachine, { kind: 'managed' | 'external' }>) => {
    const on = machine && { target: machineTarget(machine) }
    return start(() => runOnMachineAction({ id: workflowId, input: { ...on, ...inputs.payload } }), {
      started: result => navigate(workflowTraceHref(workflowId, result.id)),
      staleInputs: () => {
        inputs.setValues({})
        void options.refetch()
      },
      failed: t('testRun.runFailed'),
      fallback: t('testRun.runFailedFallback')
    })
  }
  // Before a choice the button says what every machine this workflow runs on has in common.
  const runsFromHere = target ? !isDevice(target) : type !== undefined && type !== 'android'
  const submit = () => {
    if (!ready) return
    // A device has its own run form, with its profile and start options.
    if (target && isDevice(target))
      navigate(deviceWorkflowsHref[target.kind](target.id, 'workflows', { launchWorkflow: workflowId }))
    else void run(target)
  }
  return (
    <>
      {withoutMachine ? null : (
        <WorkflowTargetField
          options={options}
          type={type}
          value={target ? choice : ''}
          onValueChange={setChoice}
          unavailable={workflow ? null : <Hint live>{t('runOnDevice.unavailable')}</Hint>}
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
      )}
      {withoutMachine || (target && !isDevice(target)) ? (
        <WorkflowRunFields
          workflow={workflow}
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

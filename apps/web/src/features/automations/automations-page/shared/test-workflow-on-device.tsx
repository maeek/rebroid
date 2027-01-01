'use client'

import { useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { Switch } from '@/components/ui/switch'
import {
  runAutomationFromEditorAction,
  runOnMachineAction
} from '@/server/orchestrator/automations/automation-run-actions'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
import { isDevice, machineTarget, workflowMachineKey } from '@/shared/model/workflows/workflow-machine'
import { hasPickedObjects, type PickedInput } from '@/shared/ui/automation/resource-input-field'
import { useStartWorkflowRun } from '@/shared/ui/automation/use-start-workflow-run'
import { WorkflowDataLossList } from '@/shared/ui/automation/workflow-data-loss'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import {
  canRunOnMachine,
  NoMachines,
  useWorkflowRunTargets,
  WorkflowTargetField
} from '@/shared/ui/automation/workflow-target-field'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import type { AutomationRun, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowValueInput } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { WorkflowDataLoss } from '@rebroid/core/contracts/automations'

const lastTargetKey = 'rebroid.workflow.test-target'

const readLastTarget = () => {
  try {
    return globalThis.localStorage?.getItem(lastTargetKey) ?? ''
  } catch {
    return ''
  }
}

const rememberTarget = (choice: string) => {
  try {
    globalThis.localStorage?.setItem(lastTargetKey, choice)
  } catch {
    // Storage may be unavailable; the next test then asks for a machine again.
  }
}

/** Without a target where the workflow runs on no machine. */
export type WorkflowTestRun = { run: AutomationRun; target?: WorkflowRunMachine }

type TestedWorkflow = {
  workflow: { id: string; name: string; inputRevision?: number; configuredSecrets?: string[] }
  inputs?: WorkflowValueInput[]
  resourceInputs?: readonly PickedInput[]
  /** What the workflow as edited can delete or overwrite. */
  losesData?: readonly WorkflowDataLoss[]
  /** What the workflow runs on as edited, or null without a machine and while a handed-over draft is read. */
  type: WorkflowMachineType | null
  /** The workflow as edited runs on no machine. */
  withoutMachine?: boolean
  unsaved: boolean
}

/**
 * Runs the workflow being edited on a machine without leaving the editor. Unsaved changes run as a one-off draft;
 * the saved workflow does not change. On desktop a managed device's display opens in the mini player.
 */
export function TestWorkflowOnDevice({
  workflow,
  inputs,
  resourceInputs,
  losesData,
  type,
  withoutMachine,
  unsaved,
  draftYaml,
  disabled,
  open: controlledOpen,
  onOpenChange,
  onRunStarted
}: TestedWorkflow & {
  /** The draft as YAML, or null when it has errors and cannot run. */
  draftYaml: string | null
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onRunStarted: (started: WorkflowTestRun) => void
}) {
  const t = useTranslations('automationWorkflows.testRun')
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
    >
      <PageBarAction
        place='test'
        icon={IconPlayerPlay}
        label={unsaved ? t('short') : t('run')}
        name={unsaved ? t('testDraft') : t('runOnDevice')}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <ResponsiveDialogTrigger asChild>
          <Button
            type='button'
            variant='secondary'
            data-workflow-run-on-device=''
            disabled={disabled}
          >
            <IconPlayerPlay
              aria-hidden
              className='size-4'
            />
            {unsaved ? t('testDraft') : t('runOnDevice')}
          </Button>
        </ResponsiveDialogTrigger>
      </PageBarAction>
      {open ? (
        <TestRunDialog
          workflow={workflow}
          inputs={inputs}
          resourceInputs={resourceInputs}
          losesData={losesData}
          type={type}
          withoutMachine={withoutMachine}
          unsaved={unsaved}
          draftYaml={draftYaml}
          close={() => setOpen(false)}
          onRunStarted={onRunStarted}
        />
      ) : null}
    </ResponsiveDialog>
  )
}

function TestRunDialog({
  workflow,
  inputs = [],
  resourceInputs,
  losesData,
  type,
  withoutMachine = false,
  unsaved,
  draftYaml,
  close,
  onRunStarted
}: TestedWorkflow & {
  draftYaml: string | null
  close: () => void
  onRunStarted: (started: WorkflowTestRun) => void
}) {
  const t = useTranslations('automationWorkflows.testRun')
  const [choice, setChoice] = useState(readLastTarget)
  const [values, setValues] = useState<Record<string, string>>({})
  const [startIfNeeded, setStartIfNeeded] = useState(false)
  const { start, pending: running } = useStartWorkflowRun()
  const options = useWorkflowRunTargets(type && { type })
  const target = withoutMachine
    ? undefined
    : options.data?.targets.find(machine => workflowMachineKey(machine) === choice && canRunOnMachine(machine, type))
  const blocked = unsaved && draftYaml === null
  const ready =
    (withoutMachine || (target && !options.isFetching)) && !blocked && hasPickedObjects(resourceInputs, values)

  const run = async () => {
    if (!ready) return
    const entered = Object.keys(values).length > 0 && { inputs: values, inputRevision: workflow.inputRevision ?? 0 }
    const draft = unsaved && draftYaml !== null ? draftYaml : undefined
    const request = () =>
      target && isDevice(target)
        ? runAutomationFromEditorAction({
            id: workflow.id,
            input: {
              targetDeviceId: target.id,
              ...entered,
              ...(target.kind === 'managed' && {
                useCurrentProfile: true,
                startPolicy: startIfNeeded ? 'start-if-needed' : 'require-running'
              })
            },
            yaml: draft
          })
        : runOnMachineAction({
            id: workflow.id,
            input: { ...(target && { target: machineTarget(target) }), ...entered },
            yaml: draft
          })
    await start(request, {
      started: result => {
        if (target) rememberTarget(workflowMachineKey(target))
        if (target && isDevice(target)) requestMiniPlayer({ kind: target.kind, id: target.id })
        onRunStarted({ run: result, target })
        close()
      },
      staleInputs: () => setValues({}),
      failed: t('runFailed'),
      fallback: t('runFailedFallback')
    })
  }

  return (
    <ResponsiveDialogContent drawerClassName='max-h-[92dvh]'>
      <ResponsiveDialogBody>
        <DialogHeader>
          <ResponsiveDialogTitle>{unsaved ? t('draftTitle') : t('title')}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {unsaved ? t('draftDescription') : t('description', { name: workflow.name })}
          </ResponsiveDialogDescription>
        </DialogHeader>
        <div className='grid gap-4'>
          {blocked ? (
            <Notice
              tone='warning'
              title={t('blockedTitle')}
              description={t('blockedDescription')}
            />
          ) : null}
          {withoutMachine ? null : (
            <WorkflowTargetField
              options={options}
              type={type}
              value={target ? choice : ''}
              onValueChange={setChoice}
              empty={<NoMachines type={type} />}
            />
          )}
          {target?.kind === 'managed' ? (
            <FormField
              layout='horizontal'
              label={t('startIfStopped')}
              controlId='workflow-test-start'
            >
              <Switch
                id='workflow-test-start'
                checked={startIfNeeded}
                onCheckedChange={setStartIfNeeded}
              />
            </FormField>
          ) : null}
          <WorkflowRunInputs
            inputs={inputs}
            resourceInputs={resourceInputs}
            configuredSecrets={workflow.configuredSecrets}
            values={values}
            onChange={setValues}
          />
          <WorkflowDataLossList losesData={losesData} />
        </div>
        <DialogActions
          submitLabel={
            <>
              <IconPlayerPlay
                aria-hidden
                className='size-4'
              />
              {unsaved ? t('testDraft') : t('run')}
            </>
          }
          disabled={!ready || running}
          onSubmit={() => void run()}
        />
      </ResponsiveDialogBody>
    </ResponsiveDialogContent>
  )
}

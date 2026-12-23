'use client'

import { useRef, useState } from 'react'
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
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  runAutomationFromEditorAction,
  runOnMachineAction
} from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
import { isDevice, machineTarget, workflowMachineKey } from '@/shared/model/workflows/workflow-machine'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import {
  canRunOnMachine,
  NoMachines,
  useWorkflowRunTargets,
  WorkflowTargetField
} from '@/shared/ui/automation/workflow-target-field'
import type { AutomationRun, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowValueInput } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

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

export type WorkflowTestRun = { run: AutomationRun; target: WorkflowRunMachine }

/**
 * Runs the workflow being edited on a machine without leaving the editor. Unsaved changes run as a one-off draft;
 * the saved workflow does not change. On desktop a managed device's display opens in the mini player.
 */
export function TestWorkflowOnDevice({
  workflow,
  inputs,
  type,
  unsaved,
  draftYaml,
  disabled,
  open: controlledOpen,
  onOpenChange,
  label,
  onRunStarted
}: {
  workflow: { id: string; name: string; inputRevision?: number; configuredSecrets?: string[] }
  inputs?: WorkflowValueInput[]
  /** What the workflow runs on as edited, or null while a handed-over draft is read. */
  type: WorkflowMachineType | null
  unsaved: boolean
  /** The draft as YAML, or null when it has errors and cannot run. */
  draftYaml: string | null
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  label?: string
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
          {label ?? (unsaved ? t('testDraft') : t('runOnDevice'))}
        </Button>
      </ResponsiveDialogTrigger>
      {open ? (
        <TestRunDialog
          workflow={workflow}
          inputs={inputs}
          type={type}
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
  type,
  unsaved,
  draftYaml,
  close,
  onRunStarted
}: {
  workflow: { id: string; name: string; inputRevision?: number; configuredSecrets?: string[] }
  inputs?: WorkflowValueInput[]
  /** What the workflow runs on as edited, or null while a handed-over draft is read. */
  type: WorkflowMachineType | null
  unsaved: boolean
  draftYaml: string | null
  close: () => void
  onRunStarted: (started: WorkflowTestRun) => void
}) {
  const t = useTranslations('automationWorkflows.testRun')
  const failureText = useFailureText()
  const [choice, setChoice] = useState(readLastTarget)
  const [values, setValues] = useState<Record<string, string>>({})
  const [startIfNeeded, setStartIfNeeded] = useState(false)
  const [running, setRunning] = useState(false)
  const pending = useRef(false)
  const options = useWorkflowRunTargets(type && { type })
  const target = options.data?.targets.find(
    machine => workflowMachineKey(machine) === choice && canRunOnMachine(machine, type)
  )
  const blocked = unsaved && draftYaml === null

  const run = async () => {
    if (!target || pending.current || blocked) return
    pending.current = true
    setRunning(true)
    const entered = Object.keys(values).length > 0 && { inputs: values, inputRevision: workflow.inputRevision ?? 0 }
    const draft = unsaved && draftYaml !== null ? draftYaml : undefined
    const request = () =>
      isDevice(target)
        ? runAutomationFromEditorAction(
            workflow.id,
            {
              targetDeviceId: target.id,
              ...entered,
              ...(target.kind === 'managed' && {
                useCurrentProfile: true,
                startPolicy: startIfNeeded ? 'start-if-needed' : 'require-running'
              })
            },
            draft
          )
        : runOnMachineAction(workflow.id, { target: machineTarget(target), ...entered }, draft)
    try {
      const result = unwrapActionResult(await request())
      if ('staleInputs' in result) {
        setValues({})
        toast({ title: t('runFailed'), description: t('staleInputs'), variant: 'danger' })
        return
      }
      rememberTarget(workflowMachineKey(target))
      if (isDevice(target)) requestMiniPlayer({ kind: target.kind, id: target.id })
      onRunStarted({ run: result, target })
      close()
    } catch (error) {
      toast({
        title: t('runFailed'),
        ...failureText.toastFields(error, t('runFailedFallback')),
        variant: 'danger'
      })
    } finally {
      pending.current = false
      setRunning(false)
    }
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
          <WorkflowTargetField
            options={options}
            type={type}
            value={target ? choice : ''}
            onValueChange={setChoice}
            empty={<NoMachines type={type} />}
          />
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
            configuredSecrets={workflow.configuredSecrets}
            values={values}
            onChange={setValues}
          />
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
          disabled={!target || running || blocked || options.isFetching}
          onSubmit={() => void run()}
        />
      </ResponsiveDialogBody>
    </ResponsiveDialogContent>
  )
}

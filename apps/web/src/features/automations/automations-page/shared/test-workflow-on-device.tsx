'use client'

import { useRef, useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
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
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { runAutomationFromEditorAction } from '@/server/orchestrator/automations/automation-run-actions'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
import { staleRunInputsMessage } from '@/shared/ui/automation/use-manual-run-inputs'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { useWorkflowTargetOptions, WorkflowTargetField, workflowTargetChoice } from './workflow-target-field'
import type { AutomationRun, RunAutomationInput } from '@/shared/contracts/automation'
import type { ShortcutDeviceOption } from '@/shared/contracts/workflow-shortcut'
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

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
    // Storage may be unavailable; the next test then asks for a device again.
  }
}

export type WorkflowTestRun = { run: AutomationRun; target: ShortcutDeviceOption }

/**
 * Runs the workflow being edited on a live device without leaving the editor. Unsaved changes run as a one-off draft;
 * the saved workflow does not change. On desktop a managed device's display opens in the mini player.
 */
export function TestWorkflowOnDevice({
  workflow,
  inputs,
  unsaved,
  draftYaml,
  disabled,
  open: controlledOpen,
  onOpenChange,
  label,
  onRunStarted
}: {
  workflow: { id: string; name: string; inputRevision?: number; configuredSecrets?: string[] }
  inputs?: WorkflowInputDeclaration[]
  unsaved: boolean
  /** The draft as YAML, or null when it has errors and cannot run. */
  draftYaml: string | null
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  label?: string
  onRunStarted: (started: WorkflowTestRun) => void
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
          {label ?? (unsaved ? 'Test draft' : 'Run on device')}
        </Button>
      </DialogTrigger>
      {open ? (
        <TestRunDialog
          workflow={workflow}
          inputs={inputs}
          unsaved={unsaved}
          draftYaml={draftYaml}
          close={() => setOpen(false)}
          onRunStarted={onRunStarted}
        />
      ) : null}
    </Dialog>
  )
}

function TestRunDialog({
  workflow,
  inputs = [],
  unsaved,
  draftYaml,
  close,
  onRunStarted
}: {
  workflow: { id: string; name: string; inputRevision?: number; configuredSecrets?: string[] }
  inputs?: WorkflowInputDeclaration[]
  unsaved: boolean
  draftYaml: string | null
  close: () => void
  onRunStarted: (started: WorkflowTestRun) => void
}) {
  const failureText = useFailureText()
  const [choice, setChoice] = useState(readLastTarget)
  const [values, setValues] = useState<Record<string, string>>({})
  const [startIfNeeded, setStartIfNeeded] = useState(false)
  const [running, setRunning] = useState(false)
  const pending = useRef(false)
  const options = useWorkflowTargetOptions(['workflow-test-targets'])
  const targets = options.data?.targets ?? []
  const target = targets.find(item => workflowTargetChoice(item) === choice)
  const blocked = unsaved && draftYaml === null

  const run = async () => {
    if (!target || pending.current || blocked) return
    pending.current = true
    setRunning(true)
    const request: RunAutomationInput = {
      targetDeviceId: target.id,
      ...(Object.keys(values).length > 0 && { inputs: values, inputRevision: workflow.inputRevision ?? 0 }),
      ...(target.kind === 'managed' && {
        useCurrentProfile: true,
        startPolicy: startIfNeeded ? 'start-if-needed' : 'require-running'
      })
    }
    try {
      const result = await runAutomationFromEditorAction(
        workflow.id,
        request,
        unsaved && draftYaml !== null ? draftYaml : undefined
      )
      if ('staleInputs' in result) {
        setValues({})
        toast({ title: 'Could not run workflow', description: staleRunInputsMessage, variant: 'danger' })
        return
      }
      rememberTarget(workflowTargetChoice(target))
      requestMiniPlayer({ kind: target.kind, id: target.id })
      onRunStarted({ run: result, target })
      close()
    } catch (error) {
      toast({
        title: 'Could not run workflow',
        ...failureText.toastFields(error, 'Check run history before starting the workflow again.'),
        variant: 'danger'
      })
    } finally {
      pending.current = false
      setRunning(false)
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{unsaved ? 'Test draft on a device' : 'Run on a device'}</DialogTitle>
        <DialogDescription>
          {unsaved
            ? 'Runs your current changes once. The saved workflow does not change.'
            : `Runs “${workflow.name}” and keeps you in the editor.`}
        </DialogDescription>
      </DialogHeader>
      <div className='grid gap-4'>
        {blocked ? (
          <Notice
            tone='warning'
            title='Fix the workflow first'
            description='The draft has errors, so it cannot run yet.'
          />
        ) : null}
        <WorkflowTargetField
          options={options}
          value={target ? choice : ''}
          onValueChange={setChoice}
          label='Device'
          placeholder='Choose a device'
          empty={
            <Notice
              title='No devices available'
              description='You need a device you own before testing this workflow.'
            />
          }
        />
        {target?.kind === 'managed' ? (
          <FormField
            layout='horizontal'
            label='Start the device if it is stopped'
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
            {unsaved ? 'Test draft' : 'Run'}
          </>
        }
        disabled={!target || running || blocked || options.isFetching}
        onSubmit={() => void run()}
      />
    </DialogContent>
  )
}

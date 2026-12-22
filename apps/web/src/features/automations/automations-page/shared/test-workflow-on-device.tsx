'use client'

import { useRef, useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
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
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { runAutomationFromEditorAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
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
  const t = useTranslations('automationWorkflows.testRun')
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
          {label ?? (unsaved ? t('testDraft') : t('runOnDevice'))}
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
  const t = useTranslations('automationWorkflows.testRun')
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
      const result = unwrapActionResult(
        await runAutomationFromEditorAction(workflow.id, request, unsaved && draftYaml !== null ? draftYaml : undefined)
      )
      if ('staleInputs' in result) {
        setValues({})
        toast({ title: t('runFailed'), description: t('staleInputs'), variant: 'danger' })
        return
      }
      rememberTarget(workflowTargetChoice(target))
      requestMiniPlayer({ kind: target.kind, id: target.id })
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
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{unsaved ? t('draftTitle') : t('title')}</DialogTitle>
        <DialogDescription>
          {unsaved ? t('draftDescription') : t('description', { name: workflow.name })}
        </DialogDescription>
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
          value={target ? choice : ''}
          onValueChange={setChoice}
          label={t('deviceLabel')}
          placeholder={t('devicePlaceholder')}
          empty={
            <Notice
              title={t('noDevicesTitle')}
              description={t('noDevicesDescription')}
            />
          }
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
    </DialogContent>
  )
}

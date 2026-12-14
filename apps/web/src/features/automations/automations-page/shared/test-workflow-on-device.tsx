'use client'

import { useRef, useState, type ReactNode } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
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
import { Switch } from '@/components/ui/switch'
import { toast } from '@/hooks/use-toast'
import { failureToastFields, getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { runAutomationFromEditorAction } from '@/server/orchestrator/automations/automation-run-actions'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { staleRunInputsMessage } from '@/shared/ui/automation/use-manual-run-inputs'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import type { AutomationRun, RunAutomationInput } from '@/shared/contracts/automation'
import type { ShortcutDeviceOption, ShortcutOptions } from '@/shared/contracts/workflow-shortcut'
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
  const [choice, setChoice] = useState(readLastTarget)
  const [values, setValues] = useState<Record<string, string>>({})
  const [startIfNeeded, setStartIfNeeded] = useState(false)
  const [running, setRunning] = useState(false)
  const pending = useRef(false)
  const options = useQuery({
    queryKey: ['workflow-test-targets'],
    queryFn: ({ signal }) => getBff<ShortcutOptions>('/api/bff/shortcuts/options?scope=all', signal),
    staleTime: 0,
    gcTime: 0,
    retry: false
  })
  const targets = options.data?.targets ?? []
  const target = targets.find(item => `${item.kind}:${item.id}` === choice)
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
      rememberTarget(`${target.kind}:${target.id}`)
      if (target.kind === 'managed') requestMiniPlayer(target.id)
      onRunStarted({ run: result, target })
      close()
    } catch (error) {
      toast({
        title: 'Could not run workflow',
        ...failureToastFields(error, 'Check run history before starting the workflow again.'),
        variant: 'danger'
      })
    } finally {
      pending.current = false
      setRunning(false)
    }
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
  } else if (!targets.length) {
    field = (
      <Notice
        title='No devices available'
        description='You need a device you own before testing this workflow.'
      />
    )
  } else {
    field = (
      <FormField
        layout='vertical'
        label='Device'
        required
      >
        <SingleSelectCombobox
          value={target ? choice : ''}
          onValueChange={setChoice}
          placeholder='Choose a device'
          options={targets.map(item => ({
            value: `${item.kind}:${item.id}`,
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
        {field}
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
          disabled={!target || running || blocked || options.isFetching}
          onClick={() => void run()}
        >
          <IconPlayerPlay
            aria-hidden
            className='size-4'
          />
          {unsaved ? 'Test draft' : 'Run'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

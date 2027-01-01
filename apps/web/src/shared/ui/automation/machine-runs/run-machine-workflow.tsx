'use client'

import { useRef, useState } from 'react'
import { IconPlayerPlay, IconSchema } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePickerOptions } from '@/hooks/use-picker-options'
import { getBff } from '@/lib/http/bff'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { useStartWorkflowRun } from '@/shared/ui/automation/use-start-workflow-run'
import { WorkflowRunFields } from '@/shared/ui/automation/workflow-run-inputs'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { hasPickedObjects } from '../resource-input-field'
import type { MachineWorkflowLaunch } from './machine-workflows-section'
import type { ActionResult } from '@/shared/actions/action-result'
import type { AutomationRun, RunnableAutomationOption, RunOnMachineInput } from '@/shared/contracts/automation'
import type { ContainerWorkspaceTargetRef, VirtualMachineTargetRef } from '@rebroid/core/automation/targets'

type Machine = VirtualMachineTargetRef | ContainerWorkspaceTargetRef

/** Asks the server to start a workflow. The features hand it in, because shared UI calls nothing of the server. */
export type RunOnMachine = (request: {
  id: string
  input: RunOnMachineInput
}) => Promise<ActionResult<AutomationRun | { staleInputs: true }>>

/** Starts one of the account's workflows for this kind of machine on this machine. */
export const RunMachineWorkflow = ({
  machine,
  runOnMachine,
  initialWorkflowId,
  onRunStarted
}: MachineWorkflowLaunch & { machine: Machine; runOnMachine: RunOnMachine }) => {
  const { kind } = machine
  const type = machineTypeWord(kind)
  const t = useTranslations('automationRuns.machine')
  const failureText = useFailureText()
  const cancelButton = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(Boolean(initialWorkflowId))
  const { start, pending: running } = useStartWorkflowRun()
  const [chosenId, setChosenId] = useState(initialWorkflowId)
  const { items, loading, error, retry } = usePickerOptions(['runnable-workflows', kind], open, signal =>
    getBff<RunnableAutomationOption[]>(`/api/bff/automations/runnable-options?type=${kind}`, signal)
  )
  const workflow = chosenId === undefined ? items?.[0] : items?.find(({ id }) => id === chosenId)
  const inputs = useManualRunInputs(workflow)

  const close = () => {
    inputs.setValues({})
    setOpen(false)
  }

  const run = async () => {
    if (!workflow) return
    await start(() => runOnMachine({ id: workflow.id, input: { target: machine, ...inputs.payload } }), {
      started: result => {
        onRunStarted(result, workflow.name)
        close()
      },
      staleInputs: () => {
        inputs.setValues({})
        retry()
      },
      failed: t('failed'),
      fallback: t('failedFallback')
    })
  }

  let notice = null
  if (error) {
    notice = (
      <Notice
        tone='danger'
        retry={{ onRetry: retry, label: t('retry'), variant: 'outline', placement: 'body' }}
      >
        {failureText.message(error, t('loadFailed'))}
      </Notice>
    )
  } else if (items?.length === 0) {
    notice = <p className='text-sm text-foreground-muted'>{t('empty', { type })}</p>
  }

  return (
    <>
      <PageBarAction
        place='section'
        icon={IconSchema}
        label={t('runShort')}
        name={t('run')}
        onClick={() => setOpen(true)}
      >
        <Button
          variant='secondary'
          onClick={() => setOpen(true)}
        >
          <IconSchema className='size-4' />
          {t('run')}
        </Button>
      </PageBarAction>
      <Dialog
        open={open}
        onOpenChange={next => {
          if (running) return
          if (next) setOpen(true)
          else close()
        }}
      >
        <DialogContent
          initialFocus={cancelButton}
          data-editor-dialog=''
          showCloseButton={!running}
        >
          <DialogHeader>
            <DialogTitle>{t('run')}</DialogTitle>
            <DialogDescription>{t('description', { type })}</DialogDescription>
          </DialogHeader>
          <fieldset
            disabled={running}
            className='grid min-w-0 gap-4'
          >
            <FormField
              label={t('workflow')}
              layout='vertical'
              error={!error && items?.length && !workflow ? t('unavailable') : undefined}
            >
              <SingleSelectCombobox
                value={workflow?.id ?? ''}
                disabled={running || !items?.length}
                onValueChange={id => {
                  setChosenId(id)
                  inputs.setValues({})
                }}
                placeholder={loading ? t('loading') : t('search')}
                options={items?.map(({ id, name }) => ({ value: id, label: name })) ?? []}
              />
            </FormField>
            <WorkflowRunFields
              workflow={workflow}
              values={inputs.values}
              onChange={inputs.setValues}
            />
            {notice}
          </fieldset>
          <DialogActions
            cancelRef={cancelButton}
            onCancel={close}
            disabled={!workflow || !hasPickedObjects(workflow.resourceInputs, inputs.values)}
            pending={running}
            pendingLabel={t('queuing')}
            onSubmit={() => void run()}
            submitLabel={
              <>
                <IconPlayerPlay className='size-4' />
                {t('run')}
              </>
            }
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

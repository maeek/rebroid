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
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import type { RunnableAutomationOption } from '@/shared/contracts/automation'
import type { MachineWorkflowLaunch } from '@/shared/ui/automation/machine-runs/machine-workflows-section'

const readWorkflows = (signal: AbortSignal) =>
  getBff<RunnableAutomationOption[]>('/api/bff/automations/runnable-options?type=virtual-machine', signal)

/** Starts one of the account's workflows for virtual machines on this machine. */
export const RunMachineWorkflow = ({
  machine: { hostId, uuid },
  initialWorkflowId,
  onRunStarted
}: MachineWorkflowLaunch & { machine: { hostId: string; uuid: string } }) => {
  const t = useTranslations('virtualMachines.machine.workflows')
  const tInputs = useTranslations('sharedUi.runInputs')
  const failureText = useFailureText()
  const cancelButton = useRef<HTMLButtonElement>(null)
  const pending = useRef(false)
  const [open, setOpen] = useState(Boolean(initialWorkflowId))
  const [running, setRunning] = useState(false)
  const [chosenId, setChosenId] = useState(initialWorkflowId)
  const { items, loading, error, retry } = usePickerOptions(
    ['runnable-workflows', 'virtual-machine'],
    open,
    readWorkflows
  )
  const workflow = chosenId === undefined ? items?.[0] : items?.find(({ id }) => id === chosenId)
  const inputs = useManualRunInputs(workflow)

  const close = () => {
    inputs.setValues({})
    setOpen(false)
  }

  const run = async () => {
    if (!workflow || pending.current) return
    pending.current = true
    setRunning(true)
    try {
      const result = unwrapActionResult(
        await runOnMachineAction(workflow.id, {
          target: { kind: 'virtual-machine', hostId, uuid },
          ...inputs.payload
        })
      )
      if ('staleInputs' in result) {
        inputs.setValues({})
        retry()
        toast({ title: t('failed'), description: tInputs('stale'), variant: 'danger' })
        return
      }
      onRunStarted(result, workflow.name)
      close()
    } catch (cause) {
      toast({ title: t('failed'), ...failureText.toastFields(cause, t('failedFallback')), variant: 'danger' })
    } finally {
      pending.current = false
      setRunning(false)
    }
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
    notice = <Notice>{t('empty')}</Notice>
  } else if (items && !workflow) {
    notice = <Notice>{t('unavailable')}</Notice>
  }

  return (
    <>
      <Button
        variant='secondary'
        onClick={() => setOpen(true)}
      >
        <IconSchema className='size-4' />
        {t('run')}
      </Button>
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
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <fieldset
            disabled={running}
            className='grid min-w-0 gap-4'
          >
            <FormField
              label={t('workflow')}
              layout='vertical'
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
            <WorkflowRunInputs
              inputs={workflow?.inputs}
              configuredSecrets={workflow?.configuredSecrets}
              values={inputs.values}
              onChange={inputs.setValues}
            />
            {notice}
          </fieldset>
          <DialogActions
            cancelRef={cancelButton}
            onCancel={close}
            disabled={!workflow}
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

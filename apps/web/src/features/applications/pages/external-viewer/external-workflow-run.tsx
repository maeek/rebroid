'use client'

import { useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { SaveWorkflowShortcut } from '@/features/shortcuts/save-workflow-shortcut'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { shortcutInputsFromRun } from '@/shared/model/shortcut-inputs'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { useWorkflowRunUpdates } from '@/shared/ui/automation/use-workflow-run-updates'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import type { AutomationRun, RunnableAutomationOption } from '@/shared/contracts/automation'

export function ExternalWorkflowRun({
  deviceId,
  attachmentId,
  workflows,
  initialWorkflowId
}: {
  initialWorkflowId?: string
  deviceId: string
  attachmentId: string
  workflows: RunnableAutomationOption[]
}) {
  const t = useTranslations('applications.externalViewer.workflow')
  const tInputs = useTranslations('sharedUi.runInputs')
  const [workflow, setWorkflow] = useState(initialWorkflowId ?? '')
  const router = useRouter()
  const [run, setRun] = useState<AutomationRun>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const selectedWorkflow = workflows.find(item => item.id === workflow)
  const inputs = useManualRunInputs(selectedWorkflow)
  const { feed, active, stopping, stop, stopError } = useWorkflowRunUpdates(run, false, async () => {
    if (run) {
      const params = new URLSearchParams({ workflow: run.automationId, attachment: attachmentId })
      setRun(await getBff<AutomationRun>(`/api/bff/automations/runs/${encodeURIComponent(run.id)}?${params}`))
    }
  })

  const start = async () => {
    if (!selectedWorkflow || pending || active) return
    setPending(true)
    setError('')
    try {
      const result = unwrapActionResult(
        await runAutomationAction(workflow, {
          targetDeviceId: deviceId,
          attachmentId,
          ...inputs.payload
        })
      )
      inputs.setValues({})
      if ('staleInputs' in result) {
        setError(tInputs('stale'))
        router.refresh()
        return
      }
      setRun(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('startFailed'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Section
      title={t('title')}
      surface='panel'
    >
      <form
        className='grid gap-3'
        onSubmit={event => {
          event.preventDefault()
          void start()
        }}
      >
        <FormField
          label={t('workflowLabel')}
          layout='vertical'
        >
          <SingleSelectCombobox
            options={workflows.map(item => ({ value: item.id, label: item.name }))}
            value={workflow}
            onValueChange={id => {
              setWorkflow(id)
              inputs.setValues({})
            }}
            disabled={active || pending}
            placeholder={t('placeholder')}
          />
        </FormField>
        {workflow && !selectedWorkflow ? <Notice>{t('unavailable')}</Notice> : null}
        <WorkflowRunInputs
          inputs={selectedWorkflow?.inputs}
          configuredSecrets={selectedWorkflow?.configuredSecrets}
          values={inputs.values}
          onChange={inputs.setValues}
        />
        <div className='flex flex-wrap items-center gap-2'>
          <MutationButton
            type='submit'
            pending={pending}
            pendingLabel={t('queuing')}
            disabled={!selectedWorkflow || active}
          >
            {t('run')}
          </MutationButton>
          {active ? (
            <MutationButton
              type='button'
              variant='outline'
              pending={stopping}
              pendingLabel={t('stopping')}
              onClick={() => void stop()}
            >
              {t('stop')}
            </MutationButton>
          ) : null}
          <SaveWorkflowShortcut
            disabled={pending}
            prefill={
              selectedWorkflow && {
                name: cutText(selectedWorkflow.name, 60),
                inputSettings: shortcutInputsFromRun(selectedWorkflow, inputs.values),
                automationId: workflow,
                presentation: 'stay-here',
                target: { kind: 'external', targetDeviceId: deviceId }
              }
            }
          />
        </div>
        {error || stopError ? <Notice tone='danger'>{error || stopError?.message}</Notice> : null}
        {run && active ? (
          <WorkflowRunProgress
            runId={run.id}
            status={feed.status}
            events={feed.events}
            stopping={stopping}
            streamError={feed.streamError}
          />
        ) : null}
        {run?.status === 'failed' ? <Notice tone='danger'>{run.error ?? t('failed')}</Notice> : null}
        {run?.status === 'success' ? <Notice tone='success'>{t('completed')}</Notice> : null}
        {run?.status === 'canceled' ? <Notice>{t('canceled')}</Notice> : null}
      </form>
    </Section>
  )
}

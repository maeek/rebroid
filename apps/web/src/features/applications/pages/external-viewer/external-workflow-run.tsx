'use client'

import { useRef, useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { SaveWorkflowShortcut } from '@/features/shortcuts/save-workflow-shortcut'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import { shortcutInputsFromRun } from '@/shared/model/shortcut-inputs'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { useRunFailureText } from '@/shared/ui/automation/use-run-failure-text'
import { useStartWorkflowRun } from '@/shared/ui/automation/use-start-workflow-run'
import { useWorkflowRunUpdates } from '@/shared/ui/automation/use-workflow-run-updates'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
import { WorkflowRunProgress } from '@/shared/ui/automation/workflow-run-progress'
import type { AutomationRun, RunnableAutomationOption } from '@/shared/contracts/automation'

export function ExternalWorkflowRun({
  deviceId,
  attachmentId,
  workflows,
  initialWorkflowId,
  canViewFullTrace = false
}: {
  initialWorkflowId?: string
  deviceId: string
  attachmentId: string
  workflows: RunnableAutomationOption[]
  /** Whether the result of a run links to its page. */
  canViewFullTrace?: boolean
}) {
  const t = useTranslations('applications.externalViewer.workflow')
  const [workflow, setWorkflow] = useState(initialWorkflowId ?? '')
  const router = useRouter()
  const [run, setRun] = useState<AutomationRun>()
  const { start, pending } = useStartWorkflowRun()
  const selectedWorkflow = workflows.find(item => item.id === workflow)
  const inputs = useManualRunInputs(selectedWorkflow)
  const runFailureText = useRunFailureText()
  const announced = useRef<string>(undefined)

  /** Says once how a run ended. */
  const announce = (ended: AutomationRun) => {
    if (announced.current === ended.id) return
    announced.current = ended.id
    const name = workflows.find(({ id }) => id === ended.automationId)?.name ?? t('title')
    const action = canViewFullTrace
      ? { label: t('viewRun'), onClick: () => router.push(workflowTraceHref(ended.automationId, ended.id)) }
      : undefined
    if (ended.status === 'failed')
      toast({
        title: t('failed', { name }),
        description: runFailureText(ended.error, ended.startedAt),
        requestId: ended.failureRequestId ?? undefined,
        variant: 'danger',
        action
      })
    else if (ended.status === 'success') toast({ title: t('completed', { name }), variant: 'success', action })
    else toast({ title: t('canceled', { name }), action })
  }

  const { feed, active, stopping, stop } = useWorkflowRunUpdates(run, false, async () => {
    if (!run) return
    const params = new URLSearchParams({ workflow: run.automationId, attachment: attachmentId })
    const next = await getBff<AutomationRun>(`/api/bff/automations/runs/${encodeURIComponent(run.id)}?${params}`)
    setRun(next)
    if (!isActiveRunStatus(next.status)) announce(next)
  })

  const submit = async () => {
    if (!selectedWorkflow || active) return
    await start(() => runAutomationAction(workflow, { targetDeviceId: deviceId, attachmentId, ...inputs.payload }), {
      started: result => {
        inputs.setValues({})
        setRun(result)
      },
      staleInputs: () => {
        inputs.setValues({})
        router.refresh()
      },
      failed: t('startFailed')
    })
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
          void submit()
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
        {run && active ? (
          <WorkflowRunProgress
            runId={run.id}
            status={feed.status}
            events={feed.events}
            stopping={stopping}
            streamError={feed.streamError}
          />
        ) : null}
      </form>
    </Section>
  )
}

'use client'

import { useRef, useState } from 'react'
import { IconPencil } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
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
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  addWebhookListenerAction,
  updateWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { triggerWorkflowOption } from '../../automations-page/triggers/automation-trigger-resource-options'
import { bindingIssue, listenerBindings, listenerDraft, ListenerInputs, useBindingIssueText } from './listener-inputs'
import { ListenerTargetFields, useListenerTarget, type ListenerMachines } from './listener-target'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

export const WebhookListenerDialog = ({
  endpointId,
  workflows,
  machines,
  listener,
  fixedWorkflow,
  endpointName,
  openInitially = false,
  review = false
}: {
  openInitially?: boolean
  fixedWorkflow?: AutomationOption
  endpointName?: string
  review?: boolean
  listener?: WebhookListener
  endpointId: string
  workflows: AutomationOption[]
  machines: ListenerMachines
}) => {
  const t = useTranslations('automationPages.webhooks.listener')
  const issueText = useBindingIssueText()
  const failureText = useFailureText()
  const tOptions = useTranslations('automationTriggers.options')
  const router = useRouter()
  const [open, setOpen] = useState(openInitially)
  const [editing, setEditing] = useState<WebhookListener | undefined>(openInitially ? listener : undefined)
  const [workflow, setWorkflow] = useState<AutomationOption | undefined>(openInitially ? fixedWorkflow : undefined)
  const target = useListenerTarget(machines, workflow, editing)
  const [bindings, setBindings] = useState(() => listenerDraft(listener))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const content = useRef<HTMLDivElement>(null)
  function changeOpen(next: boolean) {
    if (pending) return
    if (next) {
      setEditing(listener)
      setWorkflow(fixedWorkflow ?? workflows.find(item => item.id === listener?.workflowId))
      target.reset()
      setBindings(listenerDraft(listener))
      setError('')
    } else setBindings({})

    setOpen(next)
  }
  async function submit() {
    if (!endpointId || workflow?.inputRevision === undefined || !target.ready) return
    const issue = bindingIssue(workflow, bindings, editing)
    if (issue) {
      setError(issueText(issue))
      return
    }
    setPending(true)
    setError('')
    try {
      const inputBindings = listenerBindings(workflow.inputs ?? [], bindings, editing)
      if (editing)
        unwrapActionResult(
          await updateWebhookListenerAction(endpointId, editing.id, {
            revision: editing.revision,
            workflowRevision: workflow.inputRevision,
            ...target.request(),
            ...inputBindings
          })
        )
      else
        unwrapActionResult(
          await addWebhookListenerAction(endpointId, {
            workflowId: workflow.id,
            workflowRevision: workflow.inputRevision,
            ...target.request(),
            ...inputBindings
          })
        )
      setBindings({})
      setOpen(false)
      router.refresh()
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }
  const reviewLabel = fixedWorkflow ? t('reviewInputs') : t('reviewBindings')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={changeOpen}
    >
      <ResponsiveDialogTrigger asChild>
        {listener ? (
          <Button
            type='button'
            variant='ghost'
            size={review ? 'sm' : 'icon-md'}
            className={review ? 'max-sm:min-h-11' : 'max-sm:size-11'}
            aria-label={review ? undefined : t('editTitle')}
            title={review ? undefined : t('editTitle')}
          >
            {review ? reviewLabel : <IconPencil aria-hidden='true' />}
          </Button>
        ) : (
          <Button
            type='button'
            variant='secondary'
          >
            {t('add')}
          </Button>
        )}
      </ResponsiveDialogTrigger>
      {/* Focus on the machine of a saved listener would open its list over the form. */}
      <ResponsiveDialogContent
        ref={content}
        initialFocus={listener ? content : undefined}
        dialogClassName='max-h-[85dvh] overflow-y-auto sm:max-w-xl'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle>{listener ? t('editTitle') : t('add')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {listener
                ? t('editDescription', { workflow: workflow?.name ?? listener.workflowId })
                : t('addDescription')}
            </ResponsiveDialogDescription>
          </DialogHeader>
          <form
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void submit()
            }}
          >
            {!listener && !fixedWorkflow && (
              <FormField
                layout='vertical'
                label={t('workflow')}
                required
              >
                <SingleSelectCombobox
                  options={workflows.map(triggerWorkflowOption(tOptions))}
                  value={workflow?.id ?? ''}
                  onValueChange={id => {
                    const next = workflows.find(item => item.id === id)
                    if (next && workflowMachineType(next) !== target.type) target.reset()
                    setWorkflow(next)
                    setBindings({})
                  }}
                  placeholder={t('chooseWorkflow')}
                />
              </FormField>
            )}
            {(workflow || !listener) && <ListenerTargetFields target={target} />}
            {workflow && (
              <ListenerInputs
                workflow={workflow}
                listener={editing}
                draft={bindings}
                onChange={setBindings}
              />
            )}
            {!listener && workflow && target.machine && endpointName && (
              <p className='text-sm'>
                {t('summary', { endpoint: endpointName, workflow: workflow.name, machine: target.machine.name })}
              </p>
            )}
            {error && (
              <Notice
                tone='danger'
                title={error}
              />
            )}
            <DialogActions
              onCancel={() => changeOpen(false)}
              pending={pending}
              pendingLabel={t('saving')}
              disabled={!endpointId || workflow?.inputRevision === undefined || !target.ready}
              submitLabel={listener ? t('save') : t('add')}
            />
          </form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

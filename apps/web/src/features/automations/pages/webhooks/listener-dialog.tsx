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
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { AssistantHint } from '@/shared/ui/automation/assistant-mark'
import { PlanProblems, usePlanProblems } from '../../automations-page/shared/plan-check'
import { triggerWorkflowOption } from '../../automations-page/triggers/automation-trigger-resource-options'
import { listenerDraft, ListenerInputs } from './listener-inputs'
import { ListenerTargetFields, type ListenerMachines } from './listener-target'
import { useListenerForm } from './use-listener-form'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

export const WebhookListenerDialog = ({
  endpointId,
  workflows,
  machines,
  listener,
  fixedWorkflow,
  openInitially = false,
  review = false
}: {
  openInitially?: boolean
  fixedWorkflow?: AutomationOption
  review?: boolean
  listener?: WebhookListener
  endpointId: string
  workflows: AutomationOption[]
  machines: ListenerMachines
}) => {
  const t = useTranslations('automationPages.webhooks.listener')
  const tOptions = useTranslations('automationTriggers.options')
  const router = useRouter()
  const [open, setOpen] = useState(openInitially)
  const [editing, setEditing] = useState<WebhookListener | undefined>(openInitially ? listener : undefined)
  const [workflow, setWorkflow] = useState<AutomationOption | undefined>(openInitially ? fixedWorkflow : undefined)
  const form = useListenerForm(machines, workflow, editing)
  const { target, pending, error } = form
  const problems = usePlanProblems(open ? workflow?.id : undefined, 'webhook')
  const content = useRef<HTMLDivElement>(null)
  function changeOpen(next: boolean) {
    if (pending) return
    if (next) {
      setEditing(listener)
      setWorkflow(fixedWorkflow ?? workflows.find(item => item.id === listener?.workflowId))
      target.reset()
      form.setBindings(listenerDraft(listener))
      form.clearError()
    } else form.setBindings({})

    setOpen(next)
  }
  const submit = () =>
    form.save(
      () => endpointId,
      () => {
        form.setBindings({})
        setOpen(false)
        router.refresh()
      }
    )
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
                    if (next && (workflowMachineType(next) ?? undefined) !== target.type) target.reset()
                    setWorkflow(next)
                    form.setBindings({})
                  }}
                  placeholder={t('chooseWorkflow')}
                />
              </FormField>
            )}
            {target.type === 'docker' ? null : (
              <PlanProblems
                problems={problems}
                trigger='webhook'
              />
            )}
            {editing?.changedByAssistant ? <AssistantHint of='listener' /> : null}
            {(workflow || !listener) && <ListenerTargetFields target={target} />}
            {workflow && (
              <ListenerInputs
                workflow={workflow}
                listener={editing}
                draft={form.bindings}
                onChange={form.setBindings}
              />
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
              disabled={!endpointId || !form.ready || problems.length > 0}
              submitLabel={listener ? t('save') : t('add')}
            />
          </form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

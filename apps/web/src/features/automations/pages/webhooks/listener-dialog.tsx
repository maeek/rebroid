'use client'

import { useState } from 'react'
import { IconPencil } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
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
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  addWebhookListenerAction,
  updateWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isAndroidWorkflow } from '@/shared/model/workflows/workflow-machine'
import { DevicesOnlyNotice } from '@/shared/ui/automation/devices-only-notice'
import {
  triggerWorkflowOption,
  type TriggerApplication
} from '../../automations-page/triggers/automation-trigger-resource-options'
import { bindingIssue, listenerBindings, listenerDraft, ListenerInputs, useBindingIssueText } from './listener-inputs'
import { ListenerTargetFields, useListenerTarget } from './listener-target'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

export const WebhookListenerDialog = ({
  endpointId,
  workflows,
  targets,
  canStart,
  canSwitchProfile,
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
  targets: TriggerApplication[]
  canStart: boolean
  canSwitchProfile: boolean
}) => {
  const t = useTranslations('automationPages.webhooks.listener')
  const issueText = useBindingIssueText()
  const failureText = useFailureText()
  const tOptions = useTranslations('automationTriggers.options')
  const router = useRouter()
  const [open, setOpen] = useState(openInitially)
  const [editing, setEditing] = useState<WebhookListener | undefined>(openInitially ? listener : undefined)
  const [workflow, setWorkflow] = useState<AutomationOption | undefined>(openInitially ? fixedWorkflow : undefined)
  const target = useListenerTarget(targets)
  const [bindings, setBindings] = useState(() => listenerDraft(listener))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const device = target.device ?? targets.find(item => item.id === listener?.targetDeviceId)
  const runsOnDevices = Boolean(workflow && isAndroidWorkflow(workflow))
  function changeOpen(next: boolean) {
    if (pending) return
    if (next) {
      setEditing(listener)
      setWorkflow(fixedWorkflow ?? workflows.find(item => item.id === listener?.workflowId))
      target.select(listener?.targetDeviceId ?? '')
      setBindings(listenerDraft(listener))
      setError('')
    } else setBindings({})

    setOpen(next)
  }
  async function submit() {
    if (!endpointId || workflow?.inputRevision === undefined || (!listener && !target.device)) return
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
    <Dialog
      open={open}
      onOpenChange={changeOpen}
    >
      <DialogTrigger asChild>
        {listener ? (
          <Button
            type='button'
            variant='ghost'
            size={review ? 'sm' : 'icon-md'}
            className={review ? 'max-sm:min-h-11' : 'max-sm:size-11'}
            aria-label={review ? undefined : t('editBindings')}
            title={review ? undefined : t('editBindings')}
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
      </DialogTrigger>
      <DialogContent className='max-h-[85dvh] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>{listener ? t('editTitle') : t('add')}</DialogTitle>
          <DialogDescription>
            {listener
              ? t('editDescription', {
                  workflow: workflow?.name ?? listener.workflowId,
                  device: device?.name ?? listener.targetDeviceId
                })
              : t('addDescription')}
          </DialogDescription>
        </DialogHeader>
        <form
          className='grid gap-4'
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          {!listener && (
            <>
              {!fixedWorkflow && (
                <FormField
                  layout='vertical'
                  label={t('workflow')}
                  required
                >
                  <SingleSelectCombobox
                    options={workflows.map(triggerWorkflowOption(tOptions))}
                    value={workflow?.id ?? ''}
                    onValueChange={id => {
                      setWorkflow(workflows.find(item => item.id === id))
                      setBindings({})
                    }}
                    placeholder={t('chooseWorkflow')}
                  />
                </FormField>
              )}
              <ListenerTargetFields
                target={target}
                targets={targets}
                canStart={canStart}
                canSwitchProfile={canSwitchProfile}
              />
            </>
          )}
          <DevicesOnlyNotice workflow={workflow} />
          {workflow && (
            <ListenerInputs
              workflow={workflow}
              listener={editing}
              draft={bindings}
              onChange={setBindings}
            />
          )}
          {!listener && workflow && target.device && endpointName && (
            <p className='text-sm'>
              {t('summary', { endpoint: endpointName, workflow: workflow.name, device: target.device.name })}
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
            disabled={
              !endpointId || workflow?.inputRevision === undefined || !runsOnDevices || !(listener || target.device)
            }
            submitLabel={listener ? t('save') : t('add')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}

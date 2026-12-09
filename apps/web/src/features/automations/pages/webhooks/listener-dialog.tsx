'use client'

import { useState } from 'react'
import { IconPencil } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import {
  addWebhookListenerAction,
  updateWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  triggerWorkflowOption,
  type TriggerApplication
} from '../../automations-page/triggers/automation-trigger-resource-options'
import { bindingIssue, listenerBindings, listenerDraft, ListenerInputs } from './listener-inputs'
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
  const router = useRouter()
  const [open, setOpen] = useState(openInitially)
  const [editing, setEditing] = useState<WebhookListener | undefined>(openInitially ? listener : undefined)
  const [workflow, setWorkflow] = useState<AutomationOption | undefined>(openInitially ? fixedWorkflow : undefined)
  const target = useListenerTarget(targets)
  const [bindings, setBindings] = useState(() => listenerDraft(listener))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const device = target.device ?? targets.find(item => item.id === listener?.targetDeviceId)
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
      setError(issue)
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
      setError(getDisplayErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }
  const reviewLabel = fixedWorkflow ? 'Review inputs' : 'Review bindings'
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
            aria-label={review ? undefined : 'Edit bindings'}
            title={review ? undefined : 'Edit bindings'}
          >
            {review ? reviewLabel : <IconPencil aria-hidden='true' />}
          </Button>
        ) : (
          <Button
            type='button'
            variant='secondary'
          >
            Add listener
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className='max-h-[85dvh] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>{listener ? 'Edit listener bindings' : 'Add listener'}</DialogTitle>
          <DialogDescription>
            {listener ? (
              <>
                Review the inputs for {workflow?.name ?? listener.workflowId} on{' '}
                {device?.name ?? listener.targetDeviceId}. Save bindings for future deliveries.
              </>
            ) : (
              'Choose what runs when this endpoint receives an event.'
            )}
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
                  label='Workflow'
                  required
                >
                  <SingleSelectCombobox
                    options={workflows.map(triggerWorkflowOption)}
                    value={workflow?.id ?? ''}
                    onValueChange={id => {
                      setWorkflow(workflows.find(item => item.id === id))
                      setBindings({})
                    }}
                    placeholder='Choose a workflow'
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
              When {endpointName} receives a request, run {workflow.name} on {target.device.name}.
            </p>
          )}
          {error && (
            <p
              role='alert'
              className='text-sm text-danger'
            >
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type='button'
              variant='secondary'
              onClick={() => changeOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <MutationButton
              pending={pending}
              pendingLabel='Saving…'
              type='submit'
              disabled={!endpointId || workflow?.inputRevision === undefined || (!listener && !target.device)}
            >
              {listener ? 'Save bindings' : 'Add listener'}
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

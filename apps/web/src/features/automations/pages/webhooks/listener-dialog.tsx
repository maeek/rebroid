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
import { Switch } from '@/components/ui/switch'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import {
  addWebhookListenerAction,
  updateWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import {
  triggerApplicationOption,
  triggerWorkflowOption,
  type TriggerApplication
} from '../../automations-page/triggers/automation-trigger-resource-options'
import {
  appProfileMode,
  appProfileName,
  appSavedProfiles
} from '../../automations-page/triggers/automation-trigger-utils'
import { listenerBindings, listenerDraft, ListenerInputs } from './listener-inputs'
import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

export const WebhookListenerDialog = ({
  endpointId,
  workflows,
  targets,
  canStart,
  canSwitchProfile,
  listener,
  review = false
}: {
  review?: boolean
  listener?: WebhookListener
  endpointId: string
  workflows: AutomationOption[]
  targets: TriggerApplication[]
  canStart: boolean
  canSwitchProfile: boolean
}) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<WebhookListener>()
  const [workflow, setWorkflow] = useState<AutomationOption>()
  const [deviceId, setDeviceId] = useState('')
  const [bindings, setBindings] = useState(() => listenerDraft(listener))
  const [start, setStart] = useState(false)
  const [pinProfile, setPinProfile] = useState(false)
  const [mode, setMode] = useState<ApplicationProfileMode>('persistent')
  const [name, setName] = useState('default')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const device = targets.find(item => item.id === deviceId)
  const managed = device && 'storage' in device
  function selectTarget(id: string) {
    const target = targets.find(item => item.id === id)
    setDeviceId(id)
    setStart(false)
    setPinProfile(false)
    setMode(appProfileMode(target))
    setName(appProfileName(target))
  }
  function changeOpen(next: boolean) {
    if (pending) return
    if (next) {
      setEditing(listener)
      setWorkflow(workflows.find(item => item.id === listener?.workflowId))
      selectTarget(listener?.targetDeviceId ?? '')
      setBindings(listenerDraft(listener))
      setError('')
    } else setBindings({})

    setOpen(next)
  }
  async function submit() {
    if (workflow?.inputRevision === undefined || (!listener && !device)) return
    setPending(true)
    setError('')
    try {
      const inputBindings = listenerBindings(workflow.inputs ?? [], bindings, editing)
      const missing = workflow.inputs?.find(input => {
        if (!input.required || input.default !== undefined || workflow.configuredSecrets?.includes(input.key))
          return false
        const hasSaved =
          editing?.configuredSecrets.includes(input.key) && inputBindings.secretChanges?.[input.key] !== null
        return (
          !hasSaved &&
          !inputBindings.secretChanges?.[input.key] &&
          !Object.hasOwn(inputBindings.mappings, input.key) &&
          !Object.hasOwn(inputBindings.values, input.key)
        )
      })
      if (missing) {
        setError('Choose a source for required input “' + missing.key + '”.')
        return
      }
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
            targetDeviceId: deviceId,
            startPolicy: managed && start ? 'start-if-needed' : 'require-running',
            ...(managed && pinProfile
              ? { profileMode: mode, ...(mode === 'persistent' ? { profileName: name } : {}) }
              : {}),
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
            className='max-sm:size-11'
            aria-label={review ? undefined : 'Edit bindings'}
            title={review ? undefined : 'Edit bindings'}
          >
            {review ? 'Review bindings' : <IconPencil aria-hidden='true' />}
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
              <FormField
                layout='vertical'
                label='Target device'
                required
              >
                <SingleSelectCombobox
                  options={targets.map(triggerApplicationOption)}
                  value={deviceId}
                  onValueChange={selectTarget}
                  placeholder='Choose a device'
                />
              </FormField>
              {device && !managed && (
                <p className='text-sm text-foreground-muted'>
                  This device needs a verified attachment when the delivery arrives.
                </p>
              )}
              {managed && canStart && (
                <FormField
                  layout='horizontal'
                  label='Start app if needed'
                >
                  <Switch
                    checked={start}
                    onCheckedChange={setStart}
                  />
                </FormField>
              )}
              {managed && canSwitchProfile && (
                <FormField
                  layout='horizontal'
                  label='Choose a profile'
                >
                  <Switch
                    checked={pinProfile}
                    onCheckedChange={setPinProfile}
                  />
                </FormField>
              )}
              {managed && pinProfile && (
                <ApplicationProfileSelect
                  mode={mode}
                  name={name}
                  savedProfiles={appSavedProfiles(device)}
                  onModeChange={setMode}
                  onNameChange={setName}
                />
              )}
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
              disabled={workflow?.inputRevision === undefined || (!listener && !device)}
            >
              {listener ? 'Save bindings' : 'Add listener'}
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

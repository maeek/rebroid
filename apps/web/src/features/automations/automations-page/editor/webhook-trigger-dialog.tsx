'use client'

import { useId, useState } from 'react'
import { IconArrowLeft, IconClock, IconWebhook } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { focusRingClassName } from '@/components/ui/surface'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { cn } from '@/lib/utils'
import { addWebhookListenerAction, createWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { bindingIssue, listenerBindings, ListenerInputs } from '../../pages/webhooks/listener-inputs'
import { ListenerTargetFields, useListenerTarget } from '../../pages/webhooks/listener-target'
import { WebhookExpiryField, WebhookMethodField } from '../../pages/webhooks/method-field'
import type { TriggerApplication } from '../triggers/automation-trigger-resource-options'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

type EndpointRef = Pick<WebhookEndpoint, 'id' | 'name'>
type Created = EndpointRef & { url: string }

const hookUrl = (capability: string) => new URL('/hooks/' + encodeURIComponent(capability), window.location.origin).href

/**
 * "Add trigger": choose a trigger type from two tiles. A webhook continues in
 * this dialog (pick or create the webhook, pick the device, then show the new
 * URL); a schedule hands off to the schedule form through `onSchedule`.
 * Remount it (change its key) each time it opens to start from a clean form.
 */
export function AddTriggerDialog({
  open,
  onOpenChange,
  workflow,
  endpoints,
  targets,
  canStart,
  canSwitchProfile,
  dirty,
  canWebhook,
  onSchedule,
  onAdded
}: {
  canWebhook: boolean
  onSchedule: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
  workflow: AutomationOption
  endpoints: EndpointRef[]
  targets: TriggerApplication[]
  canStart: boolean
  canSwitchProfile: boolean
  dirty: boolean
  onAdded: () => void
}) {
  const router = useRouter()
  const sourceId = useId()
  const target = useListenerTarget(targets)
  const [source, setSource] = useState<'new' | 'existing'>(endpoints.length ? 'existing' : 'new')
  const [endpointId, setEndpointId] = useState('')
  const [name, setName] = useState(workflow.name + ' webhook')
  const [methods, setMethods] = useState<WebhookMethod[]>(['POST'])
  const [expiresAt, setExpiresAt] = useState<string | null>(null)
  const [bindings, setBindings] = useState({})
  const [created, setCreated] = useState<Created>()
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState<'choose' | 'webhook'>(canWebhook ? 'choose' : 'webhook')

  function changeOpen(next: boolean) {
    if (pending) return
    if (!next && (done || created)) router.refresh()
    onOpenChange(next)
  }

  const creating = source === 'new' && !created
  const ready =
    workflow.inputRevision !== undefined &&
    Boolean(target.device) &&
    (creating ? name.trim().length > 0 && methods.length > 0 : Boolean(created || endpointId))

  async function submit() {
    if (!ready || workflow.inputRevision === undefined) return
    const issue = bindingIssue(workflow, bindings)
    if (issue) {
      setError(issue)
      return
    }
    setPending(true)
    setError('')
    let endpoint: EndpointRef | undefined = source === 'new' ? created : endpoints.find(item => item.id === endpointId)
    try {
      if (!endpoint) {
        const issued = unwrapActionResult(await createWebhookAction(name.trim(), methods, expiresAt))
        const next = { id: issued.endpoint.id, name: issued.endpoint.name, url: hookUrl(issued.capability) }
        setCreated(next)
        endpoint = next
      }
      unwrapActionResult(
        await addWebhookListenerAction(endpoint.id, {
          workflowId: workflow.id,
          workflowRevision: workflow.inputRevision,
          ...target.request(),
          ...listenerBindings(workflow.inputs ?? [], bindings)
        })
      )
      onAdded()
      if (source === 'new') setDone(true)
      else {
        router.refresh()
        onOpenChange(false)
      }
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
      <DialogContent className='max-h-[85dvh] overflow-y-auto sm:max-w-xl'>
        {step === 'choose' && (
          <>
            <DialogHeader>
              <DialogTitle>Add trigger</DialogTitle>
              <DialogDescription>
                Choose what starts {workflow.name}.
                {dirty && ' Triggers run the saved workflow, so save your latest edits first.'}
              </DialogDescription>
            </DialogHeader>
            <div className='grid gap-2 sm:grid-cols-2'>
              <TriggerTile
                icon={IconClock}
                title='Schedule'
                description='Run at set times, such as every weekday at 9:00.'
                onClick={() => {
                  onOpenChange(false)
                  onSchedule()
                }}
              />
              <TriggerTile
                icon={IconWebhook}
                title='Incoming webhook'
                description='Run when another service sends a request to a URL.'
                onClick={() => setStep('webhook')}
              />
            </div>
          </>
        )}
        {step === 'webhook' && done && created && (
          <>
            <DialogHeader>
              <DialogTitle>Webhook trigger added</DialogTitle>
              <DialogDescription>
                Requests to this URL run {workflow.name}. Copy it into the sending service now: it is not shown again.
              </DialogDescription>
            </DialogHeader>
            <CreatedUrl url={created.url} />
            <DialogFooter>
              <CopyButton
                value={created.url}
                label='Copy URL'
              />
              <Button onClick={() => changeOpen(false)}>Done</Button>
            </DialogFooter>
          </>
        )}
        {step === 'webhook' && !(done && created) && (
          <>
            <DialogHeader>
              <DialogTitle>Add webhook trigger</DialogTitle>
              <DialogDescription>
                Run {workflow.name} when another service sends a request.
                {dirty && ' Triggers run the saved workflow, so save your latest edits first.'}
              </DialogDescription>
            </DialogHeader>
            <form
              className='grid gap-6'
              onSubmit={event => {
                event.preventDefault()
                void submit()
              }}
            >
              <fieldset
                className='grid gap-3'
                disabled={pending}
              >
                <legend
                  id={sourceId}
                  className='mb-2 font-medium'
                >
                  Webhook
                </legend>
                {created ? (
                  <div className='grid gap-2'>
                    <p className='text-sm'>{created.name} was created. Copy its URL now: it is only shown once.</p>
                    <CreatedUrl url={created.url} />
                    <CopyButton
                      value={created.url}
                      label='Copy URL'
                    />
                  </div>
                ) : (
                  <>
                    {endpoints.length > 0 && (
                      <RadioGroup
                        aria-labelledby={sourceId}
                        value={source}
                        onValueChange={(value: 'new' | 'existing') => setSource(value)}
                        className='grid gap-1 sm:grid-cols-2'
                      >
                        <RadioOption value='existing'>Use an existing webhook</RadioOption>
                        <RadioOption value='new'>Create a new webhook</RadioOption>
                      </RadioGroup>
                    )}
                    {source === 'existing' ? (
                      <FormField
                        layout='vertical'
                        label='Webhook'
                        description='Every workflow connected to it runs when it receives a request.'
                        required
                      >
                        <SingleSelectCombobox
                          value={endpointId}
                          onValueChange={setEndpointId}
                          options={endpoints.map(item => ({ value: item.id, label: item.name }))}
                          placeholder='Choose a webhook'
                        />
                      </FormField>
                    ) : (
                      <>
                        <FormField
                          layout='vertical'
                          label='Webhook name'
                          description='You get its URL after you add the trigger.'
                          required
                        >
                          <Input
                            value={name}
                            onChange={event => setName(event.target.value)}
                            maxLength={100}
                            required
                            autoComplete='off'
                          />
                        </FormField>
                        <Disclosure className='group min-w-0'>
                          <DisclosureSummary className='touch-control flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm text-foreground-muted hover:text-foreground'>
                            <DisclosureChevron
                              direction='right'
                              className='size-4'
                            />
                            Request options
                            <span className='text-xs'>
                              · {methods.join(', ')}
                              {expiresAt ? ' · expires' : ''}
                            </span>
                          </DisclosureSummary>
                          <div className='grid gap-4 pt-3'>
                            <WebhookMethodField
                              disabled={pending}
                              value={methods}
                              onChange={setMethods}
                            />
                            <WebhookExpiryField
                              value={expiresAt}
                              onChange={setExpiresAt}
                            />
                          </div>
                        </Disclosure>
                      </>
                    )}
                  </>
                )}
              </fieldset>
              <fieldset
                className='grid gap-3'
                disabled={pending}
              >
                <legend className='mb-2 font-medium'>Device</legend>
                <ListenerTargetFields
                  target={target}
                  targets={targets}
                  canStart={canStart}
                  canSwitchProfile={canSwitchProfile}
                />
              </fieldset>
              <ListenerInputs
                workflow={workflow}
                draft={bindings}
                onChange={setBindings}
              />
              {error && (
                <Notice
                  tone='danger'
                  title={error}
                />
              )}
              <DialogFooter>
                {canWebhook && !created && (
                  <Button
                    type='button'
                    variant='ghost'
                    className='sm:mr-auto'
                    onClick={() => {
                      setError('')
                      setStep('choose')
                    }}
                    disabled={pending}
                  >
                    <IconArrowLeft aria-hidden />
                    Back
                  </Button>
                )}
                <Button
                  type='button'
                  variant='secondary'
                  onClick={() => changeOpen(false)}
                  disabled={pending}
                >
                  {created ? 'Close' : 'Cancel'}
                </Button>
                <MutationButton
                  pending={pending}
                  pendingLabel={creating ? 'Creating…' : 'Adding…'}
                  type='submit'
                  disabled={!ready}
                >
                  {creating ? 'Create webhook and add trigger' : 'Add trigger'}
                </MutationButton>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function TriggerTile({
  icon: Icon,
  title,
  description,
  onClick
}: {
  icon: typeof IconClock
  title: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn(
        'grid min-h-28 content-start justify-items-start gap-2 rounded-panel bg-surface-band p-4 text-left transition-[background-color,scale] duration-150 ease-out hover:bg-control-hover active:scale-[0.98] touch:min-h-24',
        focusRingClassName
      )}
    >
      <span className='grid size-9 place-items-center rounded-control bg-primary/10 text-primary'>
        <Icon
          aria-hidden
          className='size-5'
        />
      </span>
      <span className='font-medium'>{title}</span>
      <span className='text-sm text-foreground-muted'>{description}</span>
    </button>
  )
}

function CreatedUrl({ url }: { url: string }) {
  return <code className='break-all select-all rounded-control bg-surface-band p-3 font-mono text-sm'>{url}</code>
}

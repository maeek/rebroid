'use client'

import { useId, useState } from 'react'
import { IconArrowLeft, IconClock, IconWebhook } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { focusRingClassName } from '@/components/ui/surface'
import { useFailureText } from '@/hooks/use-failure-text'
import { cn } from '@/lib/utils'
import { addWebhookListenerAction, createWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { SecretReveal } from '@/shared/ui/secret-reveal'
import {
  bindingIssue,
  listenerBindings,
  ListenerInputs,
  useBindingIssueText
} from '../../pages/webhooks/listener-inputs'
import {
  ListenerTargetFields,
  NoDockerWebhooks,
  useListenerTarget,
  type ListenerMachines
} from '../../pages/webhooks/listener-target'
import { WebhookExpiryField, WebhookMethodField } from '../../pages/webhooks/method-field'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { WebhookMethod } from '@rebroid/core/automation/webhook'

type EndpointRef = Pick<WebhookEndpoint, 'id' | 'name'>
type Created = EndpointRef & { url: string }

const hookUrl = (capability: string) => new URL('/hooks/' + encodeURIComponent(capability), window.location.origin).href

/**
 * "Add trigger": choose a trigger type from two tiles. A webhook continues in
 * this dialog (pick or create the webhook, pick the machine, then show the new
 * URL); a schedule hands off to the schedule form through `onSchedule`.
 * Remount it (change its key) each time it opens to start from a clean form.
 */
export function AddTriggerDialog({
  open,
  onOpenChange,
  workflow,
  endpoints,
  machines,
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
  machines: ListenerMachines
  dirty: boolean
  onAdded: () => void
}) {
  const t = useTranslations('automationEditor.addTrigger')
  const failureText = useFailureText()
  const issueText = useBindingIssueText()
  const router = useRouter()
  const sourceId = useId()
  const target = useListenerTarget(machines, workflow)
  const [source, setSource] = useState<'new' | 'existing'>(endpoints.length ? 'existing' : 'new')
  const [endpointId, setEndpointId] = useState('')
  const [name, setName] = useState(() => t('defaultWebhookName', { name: workflow.name }))
  const [methods, setMethods] = useState<WebhookMethod[]>(['POST'])
  const [expiresAt, setExpiresAt] = useState<string | null>(null)
  const [bindings, setBindings] = useState({})
  const [created, setCreated] = useState<Created>()
  const [done, setDone] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [step, setStep] = useState<'choose' | 'webhook'>('choose')

  function changeOpen(next: boolean) {
    if (pending) return
    if (!next && (done || created)) router.refresh()
    onOpenChange(next)
  }

  const creating = source === 'new' && !created
  const canStartByWebhook = workflowMachineType(workflow) !== 'docker'
  const ready =
    workflow.inputRevision !== undefined &&
    target.ready &&
    (creating ? name.trim().length > 0 && methods.length > 0 : Boolean(created || endpointId))

  async function submit() {
    if (!ready || workflow.inputRevision === undefined) return
    const issue = bindingIssue(workflow, bindings)
    if (issue) {
      setError(issueText(issue))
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
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={changeOpen}
    >
      <ResponsiveDialogContent
        dialogClassName='max-h-[85dvh] overflow-y-auto sm:max-w-xl'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          {step === 'choose' && (
            <>
              <DialogHeader>
                <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  {t('chooseDescription', { name: workflow.name })}
                  {dirty && ` ${t('dirtyNote')}`}
                </ResponsiveDialogDescription>
              </DialogHeader>
              <div className='grid gap-2 sm:grid-cols-2'>
                <TriggerTile
                  icon={IconClock}
                  title={t('scheduleTile')}
                  description={t('scheduleTileDescription')}
                  onClick={() => {
                    onOpenChange(false)
                    onSchedule()
                  }}
                />
                {canStartByWebhook && canWebhook && (
                  <TriggerTile
                    icon={IconWebhook}
                    title={t('webhookTile')}
                    description={t('webhookTileDescription')}
                    onClick={() => setStep('webhook')}
                  />
                )}
              </div>
              {!canStartByWebhook && canWebhook && <NoDockerWebhooks />}
            </>
          )}
          {step === 'webhook' && done && created && (
            <>
              <DialogHeader>
                <ResponsiveDialogTitle>{t('addedTitle')}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  {t('addedDescription', { name: workflow.name })}
                </ResponsiveDialogDescription>
              </DialogHeader>
              <SecretReveal
                value={created.url}
                className='font-mono text-sm'
              />
              <DialogFooter>
                <CopyButton
                  value={created.url}
                  label={t('copyUrl')}
                />
                <Button onClick={() => changeOpen(false)}>{t('done')}</Button>
              </DialogFooter>
            </>
          )}
          {step === 'webhook' && !(done && created) && (
            <>
              <DialogHeader>
                <ResponsiveDialogTitle>{t('webhookTitle')}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>
                  {t('webhookDescription', { name: workflow.name })}
                  {dirty && ` ${t('dirtyNote')}`}
                </ResponsiveDialogDescription>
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
                    {t('webhookLegend')}
                  </legend>
                  {created ? (
                    <div className='grid gap-2'>
                      <p className='text-sm'>{t('createdNotice', { name: created.name })}</p>
                      <SecretReveal
                        value={created.url}
                        className='font-mono text-sm'
                      />
                      <CopyButton
                        value={created.url}
                        label={t('copyUrl')}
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
                          <RadioOption value='existing'>{t('useExisting')}</RadioOption>
                          <RadioOption value='new'>{t('createNew')}</RadioOption>
                        </RadioGroup>
                      )}
                      {source === 'existing' ? (
                        <FormField
                          layout='vertical'
                          label={t('webhookLegend')}
                          description={t('existingDescription')}
                          required
                        >
                          <SingleSelectCombobox
                            value={endpointId}
                            onValueChange={setEndpointId}
                            options={endpoints.map(item => ({ value: item.id, label: item.name }))}
                            placeholder={t('choosePlaceholder')}
                          />
                        </FormField>
                      ) : (
                        <>
                          <FormField
                            layout='vertical'
                            label={t('nameLabel')}
                            description={t('nameDescription')}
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
                              {t('requestOptions')}
                              <span className='text-xs'>
                                {t('requestSummary', {
                                  methods: methods.join(', '),
                                  expires: String(Boolean(expiresAt))
                                })}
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
                  <ListenerTargetFields target={target} />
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
                <DialogActions
                  leading={
                    !created && (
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
                        {t('back')}
                      </Button>
                    )
                  }
                  cancelLabel={created ? t('close') : t('cancel')}
                  onCancel={() => changeOpen(false)}
                  pending={pending}
                  pendingLabel={creating ? t('creating') : t('adding')}
                  disabled={!ready}
                  submitLabel={creating ? t('createAndAdd') : t('title')}
                />
              </form>
            </>
          )}
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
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

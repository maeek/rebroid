'use client'

import { useId, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { updateWebhookSettingsAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { EndpointActions } from './endpoint-actions'
import { WebhookExpiryField, WebhookMethodField } from './method-field'
import type { WebhookEndpoint, WebhookSettings } from '@/shared/contracts/webhooks'

export function DeliverySettings({
  endpoint,
  disabled = false,
  children
}: {
  endpoint?: WebhookEndpoint
  disabled?: boolean
  /** The rest of the page, so the save bar stays at its end. */
  children?: ReactNode
}) {
  const t = useTranslations('automationPages.webhooks.settings')
  const format = useFormatter()
  const failureText = useFailureText()
  const router = useRouter()
  const [draft, setDraft] = useState<Partial<WebhookSettings>>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const methods = draft.allowedMethods ?? endpoint?.allowedMethods ?? ['POST']
  const expiry = draft.expiresAt === undefined ? (endpoint?.expiresAt ?? null) : draft.expiresAt
  const changes: Partial<WebhookSettings> = {}
  if (
    endpoint &&
    draft.allowedMethods &&
    (methods.length !== endpoint.allowedMethods.length ||
      methods.some(method => !endpoint.allowedMethods.includes(method)))
  )
    changes.allowedMethods = methods
  if (endpoint && expiry !== endpoint.expiresAt) changes.expiresAt = expiry
  const changeCount = Object.keys(changes).length
  const canSave = endpoint && !disabled && methods.length > 0 && changeCount > 0
  const formId = useId()
  const signature = JSON.stringify([methods.slice().sort(), expiry])
  const { saved, confirmSaved } = useSaveFeedback(signature)
  const discard = () => {
    setDraft({})
    setError('')
  }
  async function save() {
    if (!endpoint || !canSave || pending) return
    setPending(true)
    setError('')
    try {
      unwrapActionResult(await updateWebhookSettingsAction(endpoint.id, changes))
      setDraft({})
      confirmSaved(signature)
      router.refresh()
    } catch (failure) {
      setError(failureText.message(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <form
        id={formId}
        onSubmit={event => {
          event.preventDefault()
          void save()
        }}
      >
        <Section
          title={t('title')}
          className='@container/settings'
          surface='panel'
          contentClassName='gap-6'
        >
          {endpoint ? (
            <EndpointActions
              endpoint={endpoint}
              enabled={!disabled}
            />
          ) : (
            <Skeleton className='h-14 w-full' />
          )}
          {endpoint?.affectedWorkflows?.length ? (
            <p className='text-sm text-foreground-muted'>
              {t('appliesTo', { workflows: format.list(endpoint.affectedWorkflows) })}
            </p>
          ) : null}
          <fieldset
            disabled={disabled || pending || !endpoint}
            className='grid min-w-0 gap-x-form-column gap-y-5 @min-[40rem]/settings:grid-cols-2'
          >
            {endpoint ? (
              <>
                <WebhookMethodField
                  disabled={disabled || pending}
                  value={methods}
                  onChange={allowedMethods => setDraft(current => ({ ...current, allowedMethods }))}
                />
                <WebhookExpiryField
                  value={expiry}
                  onChange={expiresAt => setDraft(current => ({ ...current, expiresAt }))}
                />
              </>
            ) : (
              <>
                <Skeleton className='h-14 w-full' />
                <Skeleton className='h-20 w-full' />
              </>
            )}
          </fieldset>
          {error && (
            <Notice
              tone='danger'
              title={error}
            />
          )}
        </Section>
      </form>
      {children}
      <UnsavedChangesBar
        changeCount={changeCount}
        saving={pending}
        saved={saved}
        saveDisabled={!canSave}
        form={formId}
        onDiscard={discard}
      />
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={discard}
      />
    </>
  )
}

'use client'

import { useId, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { updateWebhookSettingsAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { EndpointActions } from './endpoint-actions'
import { WebhookExpiryField, WebhookMethodField } from './method-field'
import type { WebhookEndpoint, WebhookSettings } from '@/shared/contracts/webhooks'

const settingsOf = (endpoint: WebhookEndpoint | undefined): WebhookSettings => ({
  allowedMethods: endpoint?.allowedMethods ?? ['POST'],
  expiresAt: endpoint?.expiresAt ?? null
})

/** Only what differs, so that saving one setting leaves the other as somebody else may have changed it. */
const changesOf = (draft: WebhookSettings, saved: WebhookSettings): Partial<WebhookSettings> => {
  const methods = new Set(draft.allowedMethods)
  const sameMethods =
    methods.size === saved.allowedMethods.length && saved.allowedMethods.every(method => methods.has(method))
  return {
    ...(!sameMethods && { allowedMethods: draft.allowedMethods }),
    ...(draft.expiresAt !== saved.expiresAt && { expiresAt: draft.expiresAt })
  }
}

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
  const router = useRouter()
  const formId = useId()
  const form = useSavedDraft({
    saved: endpoint,
    toDraft: settingsOf,
    save: async (draft, saved) => {
      if (!saved) return saved
      const changed = unwrapActionResult(
        await updateWebhookSettingsAction(saved.id, changesOf(draft, settingsOf(saved)))
      )
      router.refresh()
      return changed
    },
    loading: !endpoint,
    countChanges: (draft, saved) => Object.keys(changesOf(draft, settingsOf(saved))).length
  })
  const canSave = !disabled && !form.disabled && form.draft.allowedMethods.length > 0
  return (
    <>
      <form
        id={formId}
        onSubmit={event => {
          event.preventDefault()
          if (canSave && form.bar.changeCount > 0) void form.save()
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
            disabled={disabled || form.disabled}
            className='grid min-w-0 gap-x-form-column gap-y-5 @min-[40rem]/settings:grid-cols-2'
          >
            {endpoint ? (
              <>
                <WebhookMethodField
                  disabled={disabled || form.pending}
                  value={form.draft.allowedMethods}
                  onChange={allowedMethods => form.change({ allowedMethods })}
                />
                <WebhookExpiryField
                  value={form.draft.expiresAt}
                  onChange={expiresAt => form.change({ expiresAt })}
                />
              </>
            ) : (
              <>
                <Skeleton className='h-14 w-full' />
                <Skeleton className='h-20 w-full' />
              </>
            )}
          </fieldset>
          {form.failure && (
            <Notice
              tone='danger'
              title={form.failure.message}
            />
          )}
        </Section>
      </form>
      {children}
      <UnsavedChanges
        {...form.bar}
        saveDisabled={!canSave}
        form={formId}
      />
    </>
  )
}

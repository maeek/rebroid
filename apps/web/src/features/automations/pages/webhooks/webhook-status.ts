'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { WebhookEndpointSummary } from '@/shared/contracts/webhooks'

type StatusFields = Pick<WebhookEndpointSummary, 'enabled' | 'expiresAt'>

export type WebhookState = 'enabled' | 'disabled' | 'expired'

export function webhookState(endpoint: StatusFields, now: number): WebhookState {
  if (endpoint.expiresAt && Date.parse(endpoint.expiresAt) <= now) return 'expired'
  return endpoint.enabled ? 'enabled' : 'disabled'
}

const englishStates = { enabled: 'Enabled', disabled: 'Disabled', expired: 'Expired' } satisfies Record<
  WebhookState,
  string
>

/** @deprecated English only. Use `webhookState` with `useWebhookStateLabel`. */
export function webhookStatus(endpoint: StatusFields, now: number) {
  return englishStates[webhookState(endpoint, now)]
}

/** The webhook state in the active language. */
export function useWebhookStateLabel() {
  const t = useTranslations('automationPages.webhooks.state')
  return useCallback((state: WebhookState) => t(state), [t])
}

export function useWebhookStatusTime(endpoints: readonly StatusFields[]) {
  const [now, setNow] = useState(Date.now)
  let nextExpiry = Infinity
  for (const { expiresAt } of endpoints) {
    if (!expiresAt) continue
    const time = Date.parse(expiresAt)
    if (time > now && time < nextExpiry) nextExpiry = time
  }
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    // Browsers use a signed 32-bit delay, including for expirations months away.
    const delay = Math.min(2147483647, Math.max(0, nextExpiry - Date.now()))
    const timer = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(timer)
  }, [nextExpiry, now])
  return now
}

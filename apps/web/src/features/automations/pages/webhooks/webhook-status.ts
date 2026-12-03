'use client'

import { useEffect, useState } from 'react'
import type { WebhookEndpointSummary } from '@/shared/contracts/webhooks'

type StatusFields = Pick<WebhookEndpointSummary, 'enabled' | 'expiresAt'>

export function webhookStatus(endpoint: StatusFields, now: number) {
  if (endpoint.expiresAt && Date.parse(endpoint.expiresAt) <= now) return 'Expired'
  return endpoint.enabled ? 'Enabled' : 'Disabled'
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

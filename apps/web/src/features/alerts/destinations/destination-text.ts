import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import type { AlertDestination, AlertDestinationType } from '@/shared/contracts/alerts'

/** Names of services stay as they are in every language. */
const serviceNames: Partial<Record<AlertDestinationType, string>> = {
  ntfy: 'ntfy',
  discord: 'Discord',
  slack: 'Slack',
  telegram: 'Telegram'
}

export const useDestinationTypeName = () => {
  const t = useTranslations('alerts.destinations')
  return useCallback((type: AlertDestinationType) => serviceNames[type] ?? t('webhook'), [t])
}

/** Why the last message did not arrive, as one sentence. */
export const useDeliveryProblem = () => {
  const t = useTranslations('alerts.destinations.problem')
  return useCallback(
    ({ problem, server }: AlertDestination) => {
      if (!problem) return null
      if (problem.code === 'refused' && problem.status !== null)
        return t('refusedWith', { server, status: String(problem.status) })
      return t(problem.code, { server })
    },
    [t]
  )
}

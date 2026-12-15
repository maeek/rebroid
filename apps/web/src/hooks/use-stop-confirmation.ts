'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useValueChange } from '@/hooks/use-value-change'
import { sendBff } from '@/lib/http/bff'
import type { ApplicationName } from '@/shared/contracts/application'
import type { ApplicationStopImpacts, ProfileStopImpact } from '@/shared/contracts/application-stop-impact'

// The order the summary lists what happens to each group of apps.
const summaryOrder = [
  'temporary-lost',
  'persistent-kept',
  'runtime-kept',
  'unknown'
] as const satisfies ProfileStopImpact[]

export function useStopConfirmation(targets: readonly ApplicationName[]) {
  const t = useTranslations('hooks.stopConfirmation')
  const ids = targets
    .map(app => app.id)
    .sort()
    .join(',')
  const [result, setResult] = useState<{ ids: string; impacts: ApplicationStopImpacts }>()
  useValueChange([ids], () => setResult(undefined))
  useEffect(() => {
    if (!ids) return
    const controller = new AbortController()
    void sendBff<ApplicationStopImpacts>(
      '/api/bff/devices/stop-impact',
      { ids: ids.split(',') },
      'POST',
      controller.signal
    )
      .then(impacts => {
        if (!controller.signal.aborted) setResult({ ids, impacts })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ ids, impacts: {} })
      })
    return () => controller.abort()
  }, [ids])

  const checking = Boolean(ids) && result?.ids !== ids
  const impacts = result?.ids === ids ? result.impacts : {}
  const viewerMessage = t('viewers')
  if (checking) return { checking, description: viewerMessage + ' ' + t('checking') }
  if (targets.length <= 1) {
    const impact = impacts[targets[0]?.id] ?? 'unknown'
    return { checking, description: viewerMessage + ' ' + t(`impact.${impact}`) }
  }
  const groups = new Map<ProfileStopImpact, string[]>()
  for (const app of targets) {
    const impact = impacts[app.id] ?? 'unknown'
    const names = groups.get(impact) ?? []
    names.push(app.name)
    groups.set(impact, names)
  }
  const summary: string[] = []
  const details: string[] = []
  for (const impact of summaryOrder) {
    const names = groups.get(impact)
    if (!names) continue
    summary.push(t(`summary.${impact}`, { count: names.length }))
    details.push(t('detail', { names: names.join(', '), impact: t(`impact.${impact}`) }))
  }
  return {
    checking,
    description: [viewerMessage, ...summary].join(' '),
    details: { label: t('detailsLabel'), content: details.join(' ') }
  }
}

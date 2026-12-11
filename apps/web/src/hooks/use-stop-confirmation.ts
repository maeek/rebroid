'use client'

import { useEffect, useState } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { sendBff } from '@/lib/http/bff'
import type { ApplicationName } from '@/shared/contracts/application'
import type { ApplicationStopImpacts, ProfileStopImpact } from '@/shared/contracts/application-stop-impact'

const impactText: Record<ProfileStopImpact, string> = {
  'runtime-kept': 'The current Android profile and runtime data are kept.',
  'temporary-lost': 'Stopping deletes the temporary profile and data stored only in this runtime.',
  'persistent-kept': 'The persistent profile is kept. Data stored only in this runtime is lost.',
  unknown: 'Rebroid could not confirm what will be kept. Temporary profile data may be lost.'
}

export function useStopConfirmation(targets: readonly ApplicationName[]) {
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
  const viewerMessage = 'Android stops and active viewers disconnect.'
  if (checking) return { checking, description: viewerMessage + ' Checking profile data…' }
  if (targets.length <= 1) {
    const impact = impacts[targets[0]?.id] ?? 'unknown'
    return { checking, description: viewerMessage + ' ' + impactText[impact] }
  }
  const groups = new Map<ProfileStopImpact, string[]>()
  for (const app of targets) {
    const impact = impacts[app.id] ?? 'unknown'
    const names = groups.get(impact) ?? []
    names.push(app.name)
    groups.set(impact, names)
  }
  const summaries = [
    ['temporary-lost', 'will lose temporary profile data'],
    ['persistent-kept', 'will keep persistent profile data and lose runtime-only data'],
    ['runtime-kept', 'will keep their current data'],
    ['unknown', 'could lose temporary data because the impact is unknown']
  ] as const
  const summary: string[] = []
  const details: string[] = []
  for (const [impact, consequence] of summaries) {
    const names = groups.get(impact)
    if (!names) continue
    summary.push(`${names.length} ${names.length === 1 ? 'app' : 'apps'} ${consequence}.`)
    details.push(`${names.join(', ')} — ${impactText[impact]}`)
  }
  return {
    checking,
    description: [viewerMessage, ...summary].join(' '),
    details: { label: 'Data impact by app', content: details.join(' ') }
  }
}

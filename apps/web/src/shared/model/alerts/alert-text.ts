'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import type { Alert, AlertKind } from '@/shared/contracts/alerts'
import type { Route } from 'next'

type AlertTone = 'danger' | 'warning'

export type AlertText = {
  title: string
  host: string
  /** The host, and from when it counts as an alert. */
  detail: string
  tone: AlertTone
  /** Where to look at it. None for a container whose alert is over: it may have been replaced since. */
  href: Route | null
}

type AlertTranslator = ReturnType<typeof useTranslations<'alerts'>>

// What does not work at all, against what is still working.
const tones: Record<AlertKind, AlertTone> = {
  'host.cpu': 'warning',
  'host.memory': 'warning',
  'host.disk': 'warning',
  'host.temperature': 'warning',
  'host.away': 'danger',
  'container.failed': 'danger',
  'container.unhealthy': 'warning',
  'container.update': 'warning'
}

const updateTitleOf = (name: string, reason: Alert['reason'], t: AlertTranslator) => {
  switch (reason) {
    case 'rolled-back':
      return t('text.rolledBack', { name })
    case 'uncertain':
      return t('text.updateUncertain', { name })
    default:
      return t('text.updateFailed', { name })
  }
}

const titleOf = ({ kind, target, reason, value }: Alert, t: AlertTranslator) => {
  const name = target ?? ''
  const measured = Math.round(value ?? 0)
  switch (kind) {
    case 'host.cpu':
      return t('text.cpu', { value: measured })
    case 'host.memory':
      return t('text.memory', { value: measured })
    case 'host.disk':
      return t('text.disk', { name, value: measured })
    case 'host.temperature':
      return t('text.temperature', { value: measured })
    case 'host.away':
      return t('text.away')
    case 'container.failed':
      return reason === 'restarting' ? t('text.restarting', { name }) : t('text.exited', { name, code: measured })
    case 'container.unhealthy':
      return t('text.unhealthy', { name })
    case 'container.update':
      return updateTitleOf(name, reason, t)
  }
}

const detailOf = ({ kind, limit, minutes }: Alert, host: string, t: AlertTranslator) => {
  if (limit !== null && minutes !== null)
    return t(kind === 'host.temperature' ? 'text.overDegrees' : 'text.overPercent', { host, limit, minutes })
  return host
}

const hrefOf = ({ kind, hostId, targetId, endedAt }: Alert) => {
  if (kind.startsWith('container.'))
    return targetId !== null && endedAt === null ? containerResourceHref({ hostId, id: targetId }) : null
  return isLocalDockerHost(hostId) ? pagePath('/admin/system/health') : pagePath('/admin/hosts/[hostId]', { hostId })
}

export const alertText = (alert: Alert, t: AlertTranslator): AlertText => {
  const host = alert.hostName ?? t('text.ownHost')
  return {
    title: titleOf(alert, t),
    host,
    detail: detailOf(alert, host, t),
    tone: tones[alert.kind],
    href: hrefOf(alert)
  }
}

/** Words an alert in the language of the page. */
export const useAlertText = () => {
  const t = useTranslations('alerts')
  return useCallback((alert: Alert) => alertText(alert, t), [t])
}

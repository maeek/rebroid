'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { useAlertText } from '@/shared/model/alerts/alert-text'
import { openAlertsQueryKey } from '@/shared/model/alerts/query-keys'
import { takeUnseenAlerts } from '@/shared/model/alerts/seen-alerts'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { recordNotification } from '@/shared/model/notifications/notification-inbox'
import { pagePath } from '@/shared/navigation/path'
import type { Alert, OpenAlerts } from '@/shared/contracts/alerts'

/** More than this at once, such as when a host fails, is one toast about all of them. */
const maxToasts = 2

/**
 * Tells an administrator of alerts in any page: the bell lists them all, and one that begins while the console is open
 * also shows as a toast.
 */
export const AlertWatch = () => {
  const t = useTranslations('alerts')
  const textOf = useAlertText()
  const router = useRouter()
  const told = useRef(new Set<string>())
  const first = useRef(true)
  const { data } = useQuery({
    queryKey: openAlertsQueryKey,
    queryFn: ({ signal }) => getBff<OpenAlerts>('/api/bff/alerts/open', signal),
    ...useLiveQueryOptions(['alerts'], 60_000)
  })

  const showToasts = (alerts: readonly Alert[]) => {
    if (alerts.length > maxToasts) {
      toast({
        title: t('toast.several', { count: alerts.length }),
        variant: 'warning',
        record: false,
        action: { label: t('toast.view'), onClick: () => router.push(pagePath('/admin/system/alerts')) }
      })
      return
    }
    for (const alert of alerts) {
      const { title, detail, href } = textOf(alert)
      toast({
        title,
        description: detail,
        variant: 'warning',
        // The bell gets it below, with its own time and link.
        record: false,
        action: {
          label: t('toast.view'),
          onClick: () => router.push(href ?? pagePath('/admin/system/alerts'))
        }
      })
    }
  }

  const tell = useEffectEvent((open: readonly Alert[]) => {
    const news = takeUnseenAlerts(open).filter(({ id }) => !told.current.has(id))
    for (const alert of news) {
      told.current.add(alert.id)
      const { title, detail, tone, href } = textOf(alert)
      recordNotification({
        title,
        description: detail,
        tone,
        href: href ?? pagePath('/admin/system/alerts'),
        createdAt: Date.parse(alert.startedAt)
      })
    }
    // What was already wrong when the console opened is in the bell and on the Overview, without a toast.
    if (!first.current && news.length > 0) showToasts(news)
    first.current = false
  })

  useEffect(() => {
    if (data) tell(data.open)
  }, [data])

  return null
}

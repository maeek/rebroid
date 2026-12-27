'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { purgeAllAuditEventsAction, saveAuditRetentionAction } from '@/server/audit/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useActivityQuery } from './use-activity-query'
import type { ActivityEventsTableProps } from './activity-types'
import type { AuditEvent } from '@/shared/contracts/audit'

export const useActivityEventsController = (props: ActivityEventsTableProps) => {
  const { application, loading } = props
  const query = useActivityQuery(props)
  const router = useRouter()
  const t = useTranslations('settingsActivity')
  const failure = useFailureText()
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null)
  const [retentionOpen, setRetentionOpen] = useState(false)
  const [purgeOpen, setPurgeOpen] = useState(false)
  const [isSavingRetention, startSavingRetention] = useTransition()
  const [isRefreshing, startRefreshing] = useTransition()
  const { run: runPurge, pending: isPurging } = useAction()

  const saveRetention = (days: number) => {
    if (application || loading || isSavingRetention || isPurging) return
    startSavingRetention(async () => {
      try {
        const saved = unwrapActionResult(await saveAuditRetentionAction(days))
        setRetentionOpen(false)
        toast({
          title: t('retention.updated'),
          description: t('retention.updatedDescription', { days: saved.auditRetentionDays }),
          variant: 'success'
        })
        router.refresh()
      } catch (error) {
        failure.toast(t('retention.failed'), error)
      }
    })
  }

  const purgeAll = async () => {
    if (application || loading || isSavingRetention) return
    await runPurge(
      async () => {
        const purgeResult = unwrapActionResult(await purgeAllAuditEventsAction())
        toast({
          title: t('purge.done'),
          description: t('purge.doneDescription', { count: purgeResult.purged }),
          variant: 'success'
        })
        setPurgeOpen(false)
        router.refresh()
      },
      { failed: t('purge.failed') }
    )
  }

  return {
    ...query,
    isSavingRetention,
    isRefreshing,
    isPurging,
    purgeAll,
    purgeOpen,
    refresh: () => {
      if (!loading) startRefreshing(() => router.refresh())
    },
    retentionOpen,
    saveRetention,
    selectedEvent,
    setPurgeOpen,
    setRetentionOpen,
    setSelectedEvent
  }
}

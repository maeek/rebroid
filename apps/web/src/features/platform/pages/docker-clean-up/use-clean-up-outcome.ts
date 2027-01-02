'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { removedCount } from './clean-up-amounts'
import type { DockerCleanUpRun } from '@rebroid/core/contracts/docker-clean-up'

/** Says what came of a clean-up that ends while its host is open. The outcome of an earlier one is old news. */
export const useCleanUpOutcome = (hostId: string, run: DockerCleanUpRun | undefined) => {
  const t = useTranslations('platformCleanUp.run')
  const watching = useRef<string | null>(null)
  useEffect(() => {
    if (!run) return
    if (run.state === 'running') {
      watching.current = hostId
      return
    }
    const wasRunning = watching.current === hostId
    watching.current = null
    if (!wasRunning) return
    const removed = removedCount(run)
    const kept = run.chosen - removed
    if (run.state === 'failed') {
      toast({
        title: t('failedTitle'),
        description: `${t('removed', { count: removed })} ${t('failedHelp')}`,
        variant: 'danger'
      })
      return
    }
    toast({
      title: t('finishedTitle'),
      description: [t('removed', { count: removed }), kept > 0 ? t('kept', { count: kept }) : ''].join(' ').trim(),
      variant: kept > 0 ? 'warning' : 'success'
    })
  }, [hostId, run, t])
}

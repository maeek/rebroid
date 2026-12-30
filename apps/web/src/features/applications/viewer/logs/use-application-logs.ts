'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { readApplicationLogs } from '@/features/applications/viewer/logs/read-application-logs'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { toast } from '@/hooks/use-toast'
import { isSourceUnavailableForApp, unavailableSourceMessage, type LogSource } from './app-logs-utils'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ApplicationLog } from '@/shared/contracts/application'

type UseApplicationLogsOptions = {
  app?: AppDefinition
  enabled?: boolean
}

/** Reads the selected log source while enabled; Live polls every three seconds until a read fails. */
export const useApplicationLogs = ({ app, enabled = true }: UseApplicationLogsOptions) => {
  const t = useTranslations('viewer.logs')
  const failureText = useFailureText()
  const [source, setSource] = useState<LogSource>('orchestrator')
  const [liveRequested, setLiveRequested] = useState(false)
  const sourceUnavailable = isSourceUnavailableForApp(app, source)
  const unavailableMessage = unavailableSourceMessage(t, app, source)
  const isLive = liveRequested && !sourceUnavailable
  const {
    data: log,
    isValidating,
    mutate: refreshLogs
  } = usePollingQuery<ApplicationLog>(
    // An unavailable source resolves locally to an explanation, cached apart from real output.
    ['applications', app?.id, 'logs', source, sourceUnavailable ? 'unavailable' : 'available'],
    ({ signal }) =>
      sourceUnavailable
        ? Promise.resolve({ source, collectedAt: new Date().toISOString(), output: unavailableMessage })
        : readApplicationLogs(app!.id, source, 500, signal),
    {
      enabled: Boolean(app) && enabled,
      intervalMs: enabled && isLive ? 3000 : null,
      revalidateOnMount: false,
      onError: error => {
        setLiveRequested(false)
        toast({ title: t('loadFailed'), ...failureText.toastFields(error), variant: 'danger' })
      }
    }
  )

  const changeSource = (value: string) => {
    if (value === 'adb' || value === 'container' || value === 'orchestrator') {
      setSource(value)
    }
  }

  // A failed read tells of itself through `onError`.
  const {
    refreshing,
    refresh: loadLogs,
    refreshResult
  } = useRefreshAction(() =>
    refreshLogs({ throwOnError: true }).then(
      () => true,
      () => false
    )
  )

  const setIsLive = (live: boolean) => {
    setLiveRequested(live)
    // Live mode starts by fetching the current logs.
    if (live && !sourceUnavailable) void refreshLogs()
  }

  return {
    source,
    log,
    isLive,
    isLoading: refreshing || isValidating,
    refreshResult,
    sourceUnavailable,
    changeSource,
    loadLogs,
    setIsLive
  }
}

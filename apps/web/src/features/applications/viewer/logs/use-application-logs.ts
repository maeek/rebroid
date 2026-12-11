'use client'

import { useState } from 'react'
import { getToastErrorDescription } from '@/features/applications/viewer/utils/viewer-error-utils'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { toast } from '@/hooks/use-toast'
import { getApplicationLogsAction } from '@/server/orchestrator/applications/actions/runtime/log-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isSourceUnavailableForApp, unavailableSourceMessage, type LogSource } from './app-logs-utils'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ApplicationLog } from '@/shared/contracts/application'

type UseApplicationLogsOptions = {
  app?: AppDefinition
  enabled?: boolean
}

/** Reads the selected log source while enabled; Live polls every three seconds until a read fails. */
export const useApplicationLogs = ({ app, enabled = true }: UseApplicationLogsOptions) => {
  const [source, setSource] = useState<LogSource>('orchestrator')
  const [liveRequested, setLiveRequested] = useState(false)
  const sourceUnavailable = isSourceUnavailableForApp(app, source)
  const unavailableMessage = unavailableSourceMessage(app, source)
  const isLive = liveRequested && !sourceUnavailable
  const {
    data: log,
    isValidating: isLoading,
    mutate: refreshLogs
  } = usePollingQuery<ApplicationLog>(
    // An unavailable source resolves locally to an explanation, cached apart from real output.
    ['applications', app?.id, 'logs', source, sourceUnavailable ? 'unavailable' : 'available'],
    () =>
      sourceUnavailable
        ? Promise.resolve({ source, collectedAt: new Date().toISOString(), output: unavailableMessage })
        : getApplicationLogsAction(app!.id, source, 500).then(unwrapActionResult),
    {
      enabled: Boolean(app) && enabled,
      intervalMs: enabled && isLive ? 3000 : null,
      revalidateOnMount: false,
      onError: error => {
        setLiveRequested(false)
        toast({ title: 'Could not load logs', description: getToastErrorDescription(error), variant: 'danger' })
      }
    }
  )

  const changeSource = (value: string) => {
    if (value === 'adb' || value === 'container' || value === 'orchestrator') {
      setSource(value)
    }
  }

  const loadLogs = async () => {
    await refreshLogs()
  }

  const setIsLive = (live: boolean) => {
    setLiveRequested(live)
    // Live mode starts by fetching the current logs.
    if (live && !sourceUnavailable) void refreshLogs()
  }

  return {
    source,
    log,
    isLive,
    isLoading,
    sourceUnavailable,
    changeSource,
    loadLogs,
    setIsLive
  }
}

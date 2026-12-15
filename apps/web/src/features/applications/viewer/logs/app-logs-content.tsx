'use client'

import { useTranslations } from 'next-intl'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { cn } from '@/lib/utils'
import { LogsConsole } from '@/shared/ui/logs/logs-console'
import { AppLogsControls } from './app-logs-controls'
import { useApplicationLogs } from './use-application-logs'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { RefreshResult } from '@/hooks/use-refresh-confirmation'

type AppLogsContentProps = {
  app?: AppDefinition
  className?: string
  outputClassName?: string
}

export const AppLogsContent = ({ app, className, outputClassName }: AppLogsContentProps) => {
  const { source, log, isLive, isLoading, sourceUnavailable, changeSource, loadLogs, setIsLive } = useApplicationLogs({
    app
  })

  return (
    <AppLogsLayout
      log={log}
      loading={false}
      isLoading={isLoading}
      refreshResult={{ version: log, succeeded: true }}
      followOutput={isLive}
      refreshDisabled={!app}
      onRefresh={isLive ? undefined : () => void loadLogs()}
      className={className}
      outputClassName={outputClassName}
      controls={
        <AppLogsControls
          source={source}
          isLive={isLive}
          sourceUnavailable={sourceUnavailable}
          onSourceChange={changeSource}
          onLiveChange={setIsLive}
        />
      }
    />
  )
}

export const AppLogsLoading = () => (
  <FormLoadingBoundary>
    <AppLogsLayout
      loading
      onRefresh={() => undefined}
      controls={
        <AppLogsControls
          source='orchestrator'
          isLive={false}
          sourceUnavailable
          onSourceChange={() => undefined}
          onLiveChange={() => undefined}
        />
      }
    />
  </FormLoadingBoundary>
)

const AppLogsLayout = ({
  controls,
  log,
  loading,
  isLoading = false,
  followOutput = false,
  refreshDisabled = false,
  refreshResult,
  onRefresh,
  className,
  outputClassName
}: AppLogsContentProps & {
  controls: React.ReactNode
  log?: { collectedAt: string; output: string }
  loading: boolean
  isLoading?: boolean
  followOutput?: boolean
  refreshDisabled?: boolean
  refreshResult?: RefreshResult
  onRefresh?: () => void
}) => {
  const t = useTranslations('viewer.logs')
  return (
    <LogsConsole
      refresh={{ refreshing: isLoading, disabled: refreshDisabled, result: refreshResult, onRefresh }}
      output={{ follow: followOutput, className: cn('h-[40dvh] min-h-80 max-h-[32rem]', outputClassName) }}
      loading={loading}
      log={log}
      emptyMessage={t('empty')}
      className={className}
      controls={controls}
    />
  )
}

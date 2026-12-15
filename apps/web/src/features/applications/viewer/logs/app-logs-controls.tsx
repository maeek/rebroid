import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StatusDot } from '@/components/ui/status-dot'
import { LogsToggleButton } from '@/shared/ui/logs/logs-console'
import type { LogSource } from './app-logs-utils'

type AppLogsControlsProps = {
  source: LogSource
  isLive: boolean
  sourceUnavailable: boolean
  onSourceChange: (source: string) => void
  onLiveChange: (isLive: boolean) => void
}

/** Toolbar controls sized like the rest of the log toolbar, matching the container logs Follow and filters. */
export const AppLogsControls = ({
  source,
  isLive,
  sourceUnavailable,
  onSourceChange,
  onLiveChange
}: AppLogsControlsProps) => {
  const t = useTranslations('viewer.logs')
  return (
    <>
      <span className='flex items-center gap-1.5 text-xs text-foreground-muted'>
        <span aria-hidden>{t('source')}</span>
        <Select
          value={source}
          onValueChange={onSourceChange}
        >
          <SelectTrigger
            aria-label={t('sourceLabel')}
            className='h-8 w-fit min-w-44'
          >
            <SelectValue>{t(`sources.${source}`)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='orchestrator'>{t('sources.orchestrator')}</SelectItem>
            <SelectItem value='container'>{t('sources.container')}</SelectItem>
            <SelectItem value='adb'>{t('sources.adb')}</SelectItem>
          </SelectContent>
        </Select>
      </span>
      <LogsToggleButton
        pressed={isLive}
        disabled={sourceUnavailable}
        onClick={() => onLiveChange(!isLive)}
      >
        <StatusDot
          tone={isLive ? 'primary' : 'neutral'}
          size='sm'
          pulse={isLive}
        />
        {t('live')}
      </LogsToggleButton>
    </>
  )
}

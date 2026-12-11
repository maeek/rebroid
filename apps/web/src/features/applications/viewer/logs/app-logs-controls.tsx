import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { LogsToggleButton } from '@/shared/ui/logs/logs-console'
import type { LogSource } from './app-logs-utils'

const sourceLabels: Record<LogSource, string> = {
  orchestrator: 'Orchestrator events',
  container: 'Container logs',
  adb: 'ADB logcat'
}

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
}: AppLogsControlsProps) => (
  <>
    <span className='flex items-center gap-1.5 text-xs text-foreground-muted'>
      <span aria-hidden>Source</span>
      <Select
        value={source}
        onValueChange={onSourceChange}
      >
        <SelectTrigger
          aria-label='Log source'
          className='h-8 w-fit min-w-44'
        >
          <SelectValue>{sourceLabels[source]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='orchestrator'>Orchestrator events</SelectItem>
          <SelectItem value='container'>Container logs</SelectItem>
          <SelectItem value='adb'>ADB logcat</SelectItem>
        </SelectContent>
      </Select>
    </span>
    <LogsToggleButton
      pressed={isLive}
      disabled={sourceUnavailable}
      onClick={() => onLiveChange(!isLive)}
    >
      <span
        aria-hidden
        className={cn(
          'size-1.5 rounded-full',
          isLive ? 'bg-primary motion-safe:animate-pulse' : 'bg-foreground-subtle'
        )}
      />
      Live
    </LogsToggleButton>
  </>
)

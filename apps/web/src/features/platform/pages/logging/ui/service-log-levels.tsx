'use client'

import { IconListSearch } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import {
  logLevelLabel,
  logLevelOptions,
  logLevelSummary,
  logServicePresence,
  logServices,
  type LogService,
  type LogServiceInfo,
  type LogServicePresence
} from '../model/log-services'
import type { ServiceLogSource } from '@/shared/contracts/service-logs'
import type { AdjustableLogService, LogLevel } from '@rebroid/core/logging/log-level'

export type LogLevelDraft = Record<AdjustableLogService, LogLevel>

const presenceNote: Record<Exclude<LogServicePresence, 'running'>, string> = {
  stopped: 'Stopped',
  missing: 'Not deployed'
}

const runtimeServices = logServices.filter(info => info.control.kind === 'runtime')
// Services that always log at one level have nothing to set, so they are listed only among the entries.
const deploymentServices = logServices.filter(info => info.control.kind === 'startup')

const ShowLogsButton = ({ info, onShow }: { info: LogServiceInfo; onShow: (service: LogService) => void }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label={`Show ${info.label} entries`}
        onClick={() => onShow(info.service)}
      >
        <IconListSearch />
      </Button>
    </TooltipTrigger>
    <TooltipContent>Show entries</TooltipContent>
  </Tooltip>
)

const description = (info: LogServiceInfo, presence: LogServicePresence | undefined) =>
  [info.role, presence && presence !== 'running' ? presenceNote[presence] : undefined].filter(Boolean).join(' · ')

export const ServiceLogLevels = ({
  draft,
  startupLevel,
  sources,
  loading = false,
  onLevelChange,
  onShowEntries
}: {
  draft: LogLevelDraft
  startupLevel: LogLevel
  sources?: readonly ServiceLogSource[]
  loading?: boolean
  onLevelChange: (service: AdjustableLogService, level: LogLevel) => void
  onShowEntries: (service: LogService) => void
}) => {
  const showLogs = (info: LogServiceInfo, presence: LogServicePresence | undefined) =>
    presence === 'missing' ? null : (
      <ShowLogsButton
        info={info}
        onShow={onShowEntries}
      />
    )

  return (
    <SettingsSections>
      <SettingsSection
        title='Log levels'
        description='Applied within 30 seconds, without a restart.'
      >
        {runtimeServices.map(info => {
          const presence = logServicePresence(info, sources)
          const service = info.service as AdjustableLogService
          const summaryId = `${service}-log-level-summary`
          return (
            <SettingsField
              key={info.service}
              label={info.label}
              field={service}
              description={description(info, presence)}
              contentClassName='gap-1'
            >
              <div className='grid w-fit gap-1.5'>
                <div className='flex items-center gap-1'>
                  {loading ? (
                    <SegmentedControlPlaceholder options={logLevelOptions} />
                  ) : (
                    <SegmentedControl
                      aria-label={`${info.label} log level`}
                      aria-describedby={summaryId}
                      value={draft[service]}
                      options={logLevelOptions}
                      onValueChange={next => onLevelChange(service, next)}
                    />
                  )}
                  {showLogs(info, presence)}
                </div>
                {info.control.kind === 'runtime' ? (
                  // Zero width with full minimum: the text wraps to the control's width instead of widening it.
                  <p
                    id={summaryId}
                    className='w-0 min-w-full px-1 text-xs leading-5 text-foreground-muted touch:text-sm/5'
                  >
                    {loading ? '\u00a0' : logLevelSummary(info.control, draft[service])}
                  </p>
                ) : null}
              </div>
            </SettingsField>
          )
        })}
      </SettingsSection>
      <SettingsSection
        title='Set at deployment'
        description='Change only with a restart.'
        notice={
          <Notice
            title={`Services start at ${logLevelLabel(startupLevel)}`}
            description={
              <>
                Set <code translate='no'>REBROID_LOG_LEVEL</code> to override.
              </>
            }
          />
        }
      >
        {deploymentServices.map(info => {
          const presence = logServicePresence(info, sources)
          return (
            <SettingsItem
              key={info.service}
              title={info.label}
              description={description(info, presence)}
            >
              <span className='px-3 text-sm text-foreground-muted'>
                {loading ? 'Loading' : logLevelLabel(startupLevel)}
                <span className='sr-only'>, read-only</span>
              </span>
              {showLogs(info, presence)}
            </SettingsItem>
          )
        })}
      </SettingsSection>
    </SettingsSections>
  )
}

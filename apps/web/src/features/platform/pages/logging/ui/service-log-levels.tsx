'use client'

import { IconAdjustmentsHorizontal, IconListSearch, IconServer2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import {
  logServicePresence,
  logServices,
  type LogService,
  type LogServiceInfo,
  type LogServicePresence
} from '../model/log-services'
import { useLogLabels, type LogLabels } from './use-log-labels'
import type { ServiceLogSource } from '@/shared/contracts/service-logs'
import type { AdjustableLogService, LogLevel } from '@rebroid/core/logging/log-level'

export type LogLevelDraft = Record<AdjustableLogService, LogLevel>

const runtimeServices = logServices.filter(info => info.control === 'runtime')
// Services that always log at one level have nothing to set, so they are listed only among the entries.
const deploymentServices = logServices.filter(info => info.control === 'startup')

const ShowLogsButton = ({ info, onShow }: { info: LogServiceInfo; onShow: (service: LogService) => void }) => {
  const t = useTranslations('platformLogging.levelsSection')
  const labels = useLogLabels()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={t('showServiceEntries', { service: labels.service(info.service) })}
          onClick={() => onShow(info.service)}
        >
          <IconListSearch />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{t('showEntries')}</TooltipContent>
    </Tooltip>
  )
}

const description = (
  labels: LogLabels,
  presenceNote: (presence: Exclude<LogServicePresence, 'running'>) => string,
  info: LogServiceInfo,
  presence: LogServicePresence | undefined
) =>
  [labels.role(info.service), presence && presence !== 'running' ? presenceNote(presence) : undefined]
    .filter(Boolean)
    .join(' · ')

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
  /** Absent where the page has no entries. */
  onShowEntries?: (service: LogService) => void
}) => {
  const t = useTranslations('platformLogging')
  const labels = useLogLabels()
  const presenceNote = (presence: Exclude<LogServicePresence, 'running'>) => t(`levelsSection.${presence}`)
  const showLogs = (info: LogServiceInfo, presence: LogServicePresence | undefined) =>
    presence === 'missing' || !onShowEntries ? null : (
      <ShowLogsButton
        info={info}
        onShow={onShowEntries}
      />
    )

  return (
    <SettingsSections>
      <SettingsSection
        icon={<IconAdjustmentsHorizontal />}
        title={t('levelsSection.title')}
        description={t('levelsSection.description')}
      >
        {runtimeServices.map(info => {
          const presence = logServicePresence(info, sources)
          const service = info.service as AdjustableLogService
          const summaryId = `${service}-log-level-summary`
          return (
            <SettingsField
              key={info.service}
              label={labels.service(info.service)}
              field={service}
              description={description(labels, presenceNote, info, presence)}
              contentClassName='gap-1'
            >
              <div className='grid w-fit gap-1.5'>
                <div className='flex items-center gap-1'>
                  {loading ? (
                    <SegmentedControlPlaceholder options={labels.levelOptions} />
                  ) : (
                    <SegmentedControl
                      aria-label={t('levelsSection.levelControl', { service: labels.service(info.service) })}
                      aria-describedby={summaryId}
                      value={draft[service]}
                      options={labels.levelOptions}
                      onValueChange={next => onLevelChange(service, next)}
                    />
                  )}
                  {showLogs(info, presence)}
                </div>
                {info.control === 'runtime' ? (
                  // Zero width with full minimum: the text wraps to the control's width instead of widening it.
                  <p
                    id={summaryId}
                    className='w-0 min-w-full px-1 text-xs leading-5 text-foreground-muted touch:text-sm/5'
                  >
                    {loading ? '\u00a0' : labels.levelSummary(service, draft[service])}
                  </p>
                ) : null}
              </div>
            </SettingsField>
          )
        })}
      </SettingsSection>
      <SettingsSection
        icon={<IconServer2 />}
        title={t('deploymentSection.title')}
        description={t('deploymentSection.description')}
        notice={
          <Notice
            title={t('deploymentSection.startLevel', { level: labels.level(startupLevel) })}
            description={t.rich('deploymentSection.override', {
              code: chunks => <code translate='no'>{chunks}</code>
            })}
          />
        }
      >
        {deploymentServices.map(info => {
          const presence = logServicePresence(info, sources)
          return (
            <SettingsItem
              key={info.service}
              title={labels.service(info.service)}
              description={description(labels, presenceNote, info, presence)}
            >
              <span className='px-3 text-sm text-foreground-muted'>
                {loading ? t('deploymentSection.loading') : labels.level(startupLevel)}
                <span className='sr-only'>{t('deploymentSection.readOnly')}</span>
              </span>
              {showLogs(info, presence)}
            </SettingsItem>
          )
        })}
      </SettingsSection>
    </SettingsSections>
  )
}

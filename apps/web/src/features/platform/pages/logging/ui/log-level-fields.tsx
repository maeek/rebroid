'use client'

import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { SettingsField, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import type { LogLevel } from '@rebroid/core/logging/log-level'

const levelOptions = [
  { value: 'error', label: 'Errors' },
  { value: 'warn', label: 'Warnings' },
  { value: 'info', label: 'Info' },
  { value: 'debug', label: 'Debug' }
] as const satisfies readonly { value: LogLevel; label: string }[]

const levelDescriptions: Record<LogLevel, string> = {
  error: 'Only failures that need attention.',
  warn: 'Failures and problems Rebroid recovered from.',
  info: 'Also service starts and stops, device lifecycle, backups and settings changes. Recommended.',
  debug: 'Also every request, stream and polling detail. Logs grow quickly; use it while troubleshooting.'
}

const levelLabel = (level: LogLevel) => levelOptions.find(option => option.value === level)?.label ?? level

const startupNote = (level: LogLevel) =>
  `Services start at ${levelLabel(level)}, set by REBROID_LOG_LEVEL, until the saved level reaches them.`

export const LogLevelFields = ({
  level,
  startupLevel,
  onLevelChange,
  loading = false
}: {
  level: LogLevel
  startupLevel: LogLevel
  onLevelChange: (level: LogLevel) => void
  loading?: boolean
}) => (
  <SettingsSections>
    <SettingsSection
      title='Log level'
      description='How much the orchestrator, web console and display services write to their container logs. Changes apply within 30 seconds, without a restart.'
    >
      <SettingsField
        label='Level'
        field='level'
        description={`${levelDescriptions[level]} ${startupNote(startupLevel)}`}
      >
        {loading ? (
          <SegmentedControlPlaceholder
            options={levelOptions}
            className='max-sm:grid max-sm:w-full max-sm:grid-cols-2'
          />
        ) : (
          <SegmentedControl
            aria-label='Level'
            className='max-sm:grid max-sm:w-full max-sm:grid-cols-2'
            value={level}
            options={levelOptions}
            onValueChange={onLevelChange}
          />
        )}
      </SettingsField>
    </SettingsSection>
  </SettingsSections>
)

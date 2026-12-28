import { dockerOperationLimitRanges as ranges } from '@rebroid/core/contracts/settings-forms'
import type { useTranslations } from 'next-intl'

export type LimitsTranslator = ReturnType<typeof useTranslations<'platformServices.limits'>>

/** Labels, descriptions and units are under `platformServices.limits.fields.<key>`. */
export const dockerOperationLimitFields = [
  { key: 'maxConcurrentReads', kind: 'count', ...ranges.maxConcurrentReads },
  { key: 'maxConcurrentLongOperations', kind: 'count', ...ranges.maxConcurrentLongOperations },
  { key: 'slowRequestWarningMs', kind: 'duration', ...ranges.slowRequestWarningMs },
  { key: 'longOperationTimeoutMs', kind: 'duration', ...ranges.longOperationTimeoutMs }
] as const

export const formatOperationLimitDuration = (milliseconds: number, t: LimitsTranslator) => {
  if (milliseconds % 60_000 === 0) return t('duration.minutes', { count: milliseconds / 60_000 })
  if (milliseconds % 1000 === 0) return t('duration.seconds', { count: milliseconds / 1000 })
  return t('duration.milliseconds', { count: milliseconds })
}

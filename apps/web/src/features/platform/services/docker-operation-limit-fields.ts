import type { useTranslations } from 'next-intl'

export type LimitsTranslator = ReturnType<typeof useTranslations<'platformServices.limits'>>

/** Labels, descriptions and units are under `platformServices.limits.fields.<key>`. */
export const dockerOperationLimitFields = [
  { key: 'maxConcurrentReads', kind: 'count', min: 1, max: 64 },
  { key: 'maxConcurrentLongOperations', kind: 'count', min: 1, max: 16 },
  { key: 'slowRequestWarningMs', kind: 'duration', min: 100, max: 300_000 },
  { key: 'longOperationTimeoutMs', kind: 'duration', min: 1000, max: 3_600_000 }
] as const

export const formatOperationLimitDuration = (milliseconds: number, t: LimitsTranslator) => {
  if (milliseconds % 60_000 === 0) return t('duration.minutes', { count: milliseconds / 60_000 })
  if (milliseconds % 1000 === 0) return t('duration.seconds', { count: milliseconds / 1000 })
  return t('duration.milliseconds', { count: milliseconds })
}

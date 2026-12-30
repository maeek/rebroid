'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { DetailFields } from '@/shared/ui/detail-fields'
import { limitKeys, limits, type LimitKey } from '../model/limits'
import type { ResourceQuota } from '@/shared/permissions/permissions'

const bytesPerMb = 1024 ** 2

/** A limit as people read it, in its unit. */
export const useLimitText = () => {
  const t = useTranslations('settingsUsers.limits')
  const formatters = useFormatters()
  return (key: LimitKey, stored: number | null) => {
    if (stored === null) return t('unlimited')
    if (key === 'maxMemoryMb') return formatters.memorySize(stored * bytesPerMb)
    return t(`${key}.value`, { value: limits[key].toShown(stored) })
  }
}

/** The limits that apply to an account, to read only. */
export const LimitResults = ({ quotas, loading }: { quotas: ResourceQuota; loading?: boolean }) => {
  const t = useTranslations('settingsUsers.limits')
  const text = useLimitText()
  return (
    <DetailFields
      loading={loading}
      fields={limitKeys.map(key => ({ label: t(`${key}.label`), value: text(key, quotas[key]) }))}
    />
  )
}

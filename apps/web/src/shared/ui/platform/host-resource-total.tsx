import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@/lib/formatters'
import type { SystemResourceCapacity } from '@/shared/contracts/system-resources'

export const HostResourceTotal = ({
  resource,
  capacity
}: {
  resource: 'ram' | 'cpu'
  capacity?: SystemResourceCapacity | null
}) => {
  const t = useTranslations('sharedUi.hostTotal')
  const format = createFormatters(useLocale(), useFormatter())
  const total = resource === 'ram' ? capacity?.hostMemoryBytes : capacity?.hostCpuCores
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return t('unavailable')

  const value = resource === 'ram' ? format.memorySize(total) : t('cpus', { count: total })

  return t.rich('total', {
    value,
    strong: chunks => <span className='font-medium tabular-nums text-foreground'>{chunks}</span>
  })
}

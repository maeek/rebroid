import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFormatters } from '@/lib/use-formatters'
import { hostDiskHealth } from './host-disk-health'

/** Says that the server's disk is close to its minimum, or below it. Nothing while there is room. */
export const HostDiskNotice = ({ services }: { services: object | undefined }) => {
  const t = useTranslations('platformServices.disk')
  const formatters = useFormatters()
  const disk = hostDiskHealth(services)
  if (!disk || disk.level === 'ok') return null
  const bytes = (value: number) => formatters.bytes(value, { precision: 'compact' })
  return (
    <Notice
      tone={disk.level === 'short' ? 'danger' : 'warning'}
      title={t(`${disk.level}.title`)}
      description={t(`${disk.level}.description`, { free: bytes(disk.freeBytes), minimum: bytes(disk.minimumBytes) })}
    />
  )
}

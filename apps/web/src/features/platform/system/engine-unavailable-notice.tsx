import { useTranslations } from 'next-intl'
import { Notice, type NoticeRetry } from '@/components/ui/notice'
import type { EngineUnavailableReason } from '@/shared/contracts/system-resources'

/** Stands where a page would show what it reads from the container engine. */
export const EngineUnavailableNotice = ({
  reason,
  missing,
  retry
}: {
  reason: EngineUnavailableReason
  /** What the page shows, or cannot show, without the engine. */
  missing: 'capacity' | 'health' | 'logs' | 'olderLogs'
  retry?: NoticeRetry
}) => {
  const t = useTranslations('platformSystem.engineUnavailable')
  return (
    <Notice
      tone='warning'
      title={t(`title.${reason}`)}
      description={`${t(`reason.${reason}`)} ${t(`missing.${missing}`)}`}
      retry={retry}
    />
  )
}

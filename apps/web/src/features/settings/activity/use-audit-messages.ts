import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { auditMessagesFrom } from '@/shared/model/audit-event-presentation'

/** Audit action and value labels in the active language. */
export const useAuditMessages = () => {
  const t = useTranslations('audit')
  return useMemo(() => auditMessagesFrom(t), [t])
}

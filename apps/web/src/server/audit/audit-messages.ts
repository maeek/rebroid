import { getTranslations } from 'next-intl/server'
import 'server-only'
import { auditMessagesFrom } from '@/shared/model/audit-event-presentation'

/** Audit action and value labels in the request's language. */
export const getAuditMessages = async () => auditMessagesFrom(await getTranslations('audit'))

import 'server-only'
import { getTranslations } from 'next-intl/server'
import { auditMessagesFrom } from '@/shared/model/audit-event-presentation'

/** Audit action and value labels in the request's language. */
export const getAuditMessages = async () => auditMessagesFrom(await getTranslations('audit'))

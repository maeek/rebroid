import { requireAdmin } from '@/server/auth/authorization'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { ApiAccessPageClient } from './page-client'

export default async function ApiAccessPageEntry() {
  await requireAdmin()
  const { dockerContainers } = readAccessRules()
  return <ApiAccessPageClient initialRules={{ dockerContainers }} />
}

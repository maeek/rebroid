import { requireAdmin } from '@/server/auth/authorization'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readAssistantTokens } from '@/server/users/assistant-tokens'
import { AssistantsPageClient } from './page-client'

export default async function AssistantsPageEntry() {
  await requireAdmin()
  return (
    <AssistantsPageClient
      initialRules={readAccessRules()}
      tokens={await readAssistantTokens()}
    />
  )
}

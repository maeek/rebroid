import AiProvidersListPageEntry from '@/features/settings/orchestrator/pages/ai-providers-list/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/integrations/ai-providers')

export default async function AiProvidersPage() {
  await requireFeature('feature.ai')
  return <AiProvidersListPageEntry />
}

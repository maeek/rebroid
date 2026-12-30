import AiProviderDetailPageEntry from '@/features/settings/orchestrator/pages/ai-provider-detail/page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/integrations/ai-providers/[providerId]')

export default async function AiProviderPage({ params }: PageProps<'/admin/integrations/ai-providers/[providerId]'>) {
  await requireFeature('feature.ai')
  return <AiProviderDetailPageEntry params={params} />
}

import { pageMetadata } from '@/shared/navigation/page-metadata'
import { PageTop } from '@/shared/ui/page/page-top'

export const generateMetadata = pageMetadata('/machines/android/[slug]/ai-agent')

/** The layout shows this section. */
export default function DeviceAiAgentPage() {
  return <PageTop />
}

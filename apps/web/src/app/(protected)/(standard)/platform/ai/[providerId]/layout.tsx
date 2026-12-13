import type { ReactNode } from 'react'
import { AiFeatureGate } from '@/features/settings/orchestrator/ai-providers/ai-feature-gate'
import { AiProviderEditPageSkeleton } from '@/features/settings/orchestrator/ai-providers/ai-provider-page-skeletons'

export default function AiProviderLayout({ children }: { children: ReactNode }) {
  return <AiFeatureGate fallback={<AiProviderEditPageSkeleton />}>{children}</AiFeatureGate>
}

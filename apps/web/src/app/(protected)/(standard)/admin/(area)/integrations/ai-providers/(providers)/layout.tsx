import type { ReactNode } from 'react'
import { AiFeatureGate } from '@/features/settings/orchestrator/ai-providers/ai-feature-gate'
import { AiProvidersPageSkeleton } from '@/features/settings/orchestrator/ai-providers/ai-provider-page-skeletons'

export default function AiProvidersLayout({ children }: { children: ReactNode }) {
  return <AiFeatureGate fallback={<AiProvidersPageSkeleton />}>{children}</AiFeatureGate>
}

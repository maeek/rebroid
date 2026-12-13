import { Suspense, type ReactNode } from 'react'
import { requireFeature } from '@/server/orchestrator/features'

async function AiFeature({ children }: { children: ReactNode }) {
  await requireFeature('feature.ai')
  return children
}

/**
 * The feature check reads orchestrator data, so it streams behind the page skeleton instead of blocking navigation;
 * a loading.tsx beside a layout would not cover the layout's own await.
 */
export const AiFeatureGate = ({ fallback, children }: { fallback: ReactNode; children: ReactNode }) => (
  <Suspense fallback={fallback}>
    <AiFeature>{children}</AiFeature>
  </Suspense>
)

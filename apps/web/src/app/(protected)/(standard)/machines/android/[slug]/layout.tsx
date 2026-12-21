import type { ReactNode } from 'react'
import { ApplicationViewerRouteLayout } from '@/features/applications/pages/application-viewer/page-layout.server'
import { requireFeature } from '@/server/orchestrator/features'

export default async function ManagedDeviceLayout(props: { children: ReactNode; params: Promise<{ slug: string }> }) {
  await requireFeature('feature.android')
  return <ApplicationViewerRouteLayout {...props} />
}

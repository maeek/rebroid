import { Suspense, type ReactNode } from 'react'
import { AppPageSkeleton } from '@/features/applications/detail/app-page-skeleton'
import { ApplicationViewerRouteLayout } from '@/features/applications/pages/application-viewer/page-layout.server'
import { AppActivityLoading } from '@/features/settings/activity/activity-page-skeleton'
import { requireFeature } from '@/server/orchestrator/features'

type Props = { children: ReactNode; params: Promise<{ slug: string }> }

async function ManagedDevice(props: Props) {
  await requireFeature('feature.android')
  return <ApplicationViewerRouteLayout {...props} />
}

export default function ManagedDeviceLayout(props: Props) {
  // The loading.tsx beside this layout does not cover what the layout itself waits for.
  return (
    <Suspense fallback={<AppPageSkeleton activity={<AppActivityLoading />} />}>
      <ManagedDevice {...props} />
    </Suspense>
  )
}

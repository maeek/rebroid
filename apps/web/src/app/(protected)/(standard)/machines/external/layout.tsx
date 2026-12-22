import { Suspense, type ReactNode } from 'react'
import { ExternalDeviceDetailLoading } from '@/features/applications/pages/external-devices/device-detail-layout'
import { requireFeature } from '@/server/orchestrator/features'

async function ExternalDevicesFeature({ children }: { children: ReactNode }) {
  await requireFeature('feature.external-devices')
  return children
}

export default function ExternalDevicesLayout({ children }: { children: ReactNode }) {
  // The feature check reads runtime data, so it streams behind the device skeleton instead of blocking navigation;
  // a loading.tsx beside this layout would not cover the layout's own await.
  return (
    <Suspense fallback={<ExternalDeviceDetailLoading />}>
      <ExternalDevicesFeature>{children}</ExternalDevicesFeature>
    </Suspense>
  )
}

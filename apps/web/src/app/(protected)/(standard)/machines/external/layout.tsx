import { Suspense, type ReactNode } from 'react'
import { ExternalDeviceDetailRouteLoading } from '@/features/applications/pages/external-devices/device-detail-route-loading'
import { requireFeature } from '@/server/orchestrator/features'

async function ExternalDevicesFeature({ children }: { children: ReactNode }) {
  await requireFeature('feature.external-devices')
  return children
}

export default function ExternalDevicesLayout({ children }: { children: ReactNode }) {
  // The feature check reads runtime data, so it streams behind the device skeleton instead of blocking navigation;
  // a loading.tsx beside this layout would not cover the layout's own await.
  return (
    <Suspense fallback={<ExternalDeviceDetailRouteLoading />}>
      <ExternalDevicesFeature>{children}</ExternalDevicesFeature>
    </Suspense>
  )
}

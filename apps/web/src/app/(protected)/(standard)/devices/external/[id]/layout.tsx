import { Suspense, type ReactNode } from 'react'
import { ExternalDeviceDetailRouteLoading } from '@/features/applications/pages/external-devices/device-detail-route-loading'

export default function ExternalDeviceLayout({ children }: { children: ReactNode }) {
  // Keep the revealed device shell during same-device navigation while the next section resolves.
  return <Suspense fallback={<ExternalDeviceDetailRouteLoading />}>{children}</Suspense>
}

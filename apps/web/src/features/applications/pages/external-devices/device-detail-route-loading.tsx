'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { ExternalDeviceDetailLoading } from './device-detail-layout'

function RequestedViewLoading() {
  const search = useSearchParams()
  return <ExternalDeviceDetailLoading requested={search.get('view')} />
}

export function ExternalDeviceDetailRouteLoading() {
  return (
    <Suspense fallback={<ExternalDeviceDetailLoading />}>
      <RequestedViewLoading />
    </Suspense>
  )
}

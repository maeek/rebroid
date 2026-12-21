'use client'

import { VolumesPageClient } from './volumes-page-client'
import type { PoolView } from './inventory-model'

export const VolumesPageLoading = ({ view = 'overview' }: { view?: PoolView }) => (
  <VolumesPageClient
    loading
    view={view}
  />
)

/** The loading state of a pool's Volumes tab. */
export const PoolVolumesLoading = () => <VolumesPageLoading view='volumes' />

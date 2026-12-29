import type { ReactNode } from 'react'
import { VolumesPageEntry } from '@/features/virtual-machines/admin/volumes-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

/** Keeps the storage pool while the sections below change. */
export default async function StoragePoolLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; poolUuid: string }>
}) {
  await requireFeature('feature.virtual-machines')
  const { hostId, poolUuid } = await params
  return (
    <VolumesPageEntry
      hostId={hostId}
      poolUuid={poolUuid}
    >
      {children}
    </VolumesPageEntry>
  )
}

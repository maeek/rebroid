import type { ReactNode } from 'react'
import { NetworkPageEntry } from '@/features/virtual-machines/admin/network-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

/** Keeps the network while the sections below change. */
export default async function NetworkLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; networkUuid: string }>
}) {
  await requireFeature('feature.virtual-machines')
  const { hostId, networkUuid } = await params
  return (
    <NetworkPageEntry
      hostId={hostId}
      uuid={networkUuid}
    >
      {children}
    </NetworkPageEntry>
  )
}

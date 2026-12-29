import type { ReactNode } from 'react'
import { RuntimeNetworkFrameEntry } from '@/features/platform/pages/runtime-network-detail/page-entry'

/** Keeps the network while the sections below change. */
export default async function RuntimeNetworkLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; id: string }>
}) {
  const { hostId, id } = await params
  return (
    <RuntimeNetworkFrameEntry
      hostId={hostId}
      id={id}
    >
      {children}
    </RuntimeNetworkFrameEntry>
  )
}

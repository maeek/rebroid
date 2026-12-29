import type { ReactNode } from 'react'
import { RuntimeVolumeFrameEntry } from '@/features/platform/pages/runtime-volume-detail/page-entry'

/** Keeps the volume while the sections below change. */
export default async function RuntimeVolumeLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; name: string }>
}) {
  const { hostId, name } = await params
  return (
    <RuntimeVolumeFrameEntry
      hostId={hostId}
      id={name}
    >
      {children}
    </RuntimeVolumeFrameEntry>
  )
}

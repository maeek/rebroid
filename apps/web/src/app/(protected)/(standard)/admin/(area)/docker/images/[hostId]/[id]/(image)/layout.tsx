import type { ReactNode } from 'react'
import { RuntimeImageFrameEntry } from '@/features/platform/pages/runtime-image-detail/page-entry'

/** Keeps the image and a pull it started while the sections below change. */
export default async function RuntimeImageLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; id: string }>
}) {
  const { hostId, id } = await params
  return (
    <RuntimeImageFrameEntry
      hostId={hostId}
      id={id}
    >
      {children}
    </RuntimeImageFrameEntry>
  )
}

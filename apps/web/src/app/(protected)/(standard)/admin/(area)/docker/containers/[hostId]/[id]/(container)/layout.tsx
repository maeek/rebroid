import type { ReactNode } from 'react'
import { RuntimeContainerFrameEntry } from '@/features/platform/pages/runtime-container-detail/page-entry'

/** Keeps the container and its terminal while the sections below change. */
export default async function RuntimeContainerLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; id: string }>
}) {
  const { hostId, id } = await params
  return (
    <RuntimeContainerFrameEntry
      hostId={hostId}
      id={id}
    >
      {children}
    </RuntimeContainerFrameEntry>
  )
}

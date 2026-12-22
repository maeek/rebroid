import type { ReactNode } from 'react'
import { RuntimeImageFrameEntry } from '@/features/platform/pages/runtime-image-detail/page-entry'

/** Keeps the image and a pull it started while the sections below change. */
export default async function RuntimeImageLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  return <RuntimeImageFrameEntry id={(await params).id}>{children}</RuntimeImageFrameEntry>
}

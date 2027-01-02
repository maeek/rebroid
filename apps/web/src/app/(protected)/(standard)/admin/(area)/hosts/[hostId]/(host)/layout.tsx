import type { ReactNode } from 'react'
import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'
import { requireHostPages } from '@/server/orchestrator/features'

/** Keeps the host while the sections below change. */
export default async function HostLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string }>
}) {
  await requireHostPages()
  const { hostId } = await params
  return <HostPageEntry hostId={hostId}>{children}</HostPageEntry>
}

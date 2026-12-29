import type { ReactNode } from 'react'
import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'
import { requireAnyFeature } from '@/server/orchestrator/features'
import { hostFeatures } from '@/shared/model/features/host-features'

/** Keeps the host while the sections below change. */
export default async function HostLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string }>
}) {
  await requireAnyFeature(hostFeatures)
  const { hostId } = await params
  return <HostPageEntry hostId={hostId}>{children}</HostPageEntry>
}

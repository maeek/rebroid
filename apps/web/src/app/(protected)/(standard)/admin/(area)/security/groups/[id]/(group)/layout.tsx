import type { ReactNode } from 'react'
import { GroupDetailPageEntry } from '@/features/settings/users/pages/group-detail/page-entry'

/** Keeps the group while the sections below change. */
export default async function GroupLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return <GroupDetailPageEntry id={id}>{children}</GroupDetailPageEntry>
}

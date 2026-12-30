import type { ReactNode } from 'react'
import { UserDetailPageEntry } from '@/features/settings/users/pages/user-detail/page-entry'

/** Keeps the user while the sections below change. */
export default async function UserLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return <UserDetailPageEntry id={id}>{children}</UserDetailPageEntry>
}

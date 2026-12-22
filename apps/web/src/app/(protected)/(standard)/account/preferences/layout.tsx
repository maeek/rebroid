import type { ReactNode } from 'react'
import { getCurrentUser } from '@/server/auth/authorization'

export default async function GeneralPreferencesLayout({ children }: { children: ReactNode }) {
  await getCurrentUser()
  return children
}

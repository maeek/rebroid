import type { ReactNode } from 'react'
import { requireAdmin } from '@/server/auth/authorization'

/** Every administration page except the overview, which shows other accounts only what they may see. */
export default async function AdministrationLayout({ children }: { children: ReactNode }) {
  await requireAdmin()

  return children
}

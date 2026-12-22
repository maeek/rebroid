'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { ShellUser } from '@/shared/contracts/shell-user'

const ShellUserContext = createContext<ShellUser | null>(null)

export const ShellUserProvider = ({ user, children }: { user: ShellUser; children: ReactNode }) => (
  <ShellUserContext value={user}>{children}</ShellUserContext>
)

/** The signed-in account as the shell knows it, or null outside the console. For what to show, never for access. */
export const useShellUser = () => useContext(ShellUserContext)

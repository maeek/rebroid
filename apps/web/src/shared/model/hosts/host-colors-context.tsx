'use client'

import { createContext, useCallback, useContext, type ReactNode } from 'react'
import { pagePath } from '@/shared/navigation/path'

/** The colour key of each agent by its host id. */
export type HostColors = Readonly<Record<string, string>>

/** What the shell of an account knows about the agents. */
export type ShellHosts = {
  colors: HostColors
  /** The agents whose page this account may open. */
  openable: readonly string[]
  /** What an administrator named Rebroid's own machine, or null while it has the name it came with. */
  localName?: string | null
}

const HostColorsContext = createContext<HostColors>({})
const OpenableHostsContext = createContext<readonly string[]>([])
const LocalHostNameContext = createContext<string | null>(null)

/** The agents are read once for the whole console, so every page draws one alike without asking for it. */
export const HostColorsProvider = ({
  colors,
  openable = [],
  localName = null,
  children
}: Pick<ShellHosts, 'colors'> & Partial<ShellHosts> & { children: ReactNode }) => (
  <HostColorsContext value={colors}>
    <OpenableHostsContext value={openable}>
      <LocalHostNameContext value={localName}>{children}</LocalHostNameContext>
    </OpenableHostsContext>
  </HostColorsContext>
)

export const useHostColor = (hostId: string | null | undefined): string | null =>
  useContext(HostColorsContext)[hostId ?? ''] ?? null

/**
 * The page of an agent, or null where there is none for this account: it is not an administrator, the agent is gone
 * or is Rebroid's own without libvirt, or agents are off. For what to show, never for access: the page checks that itself.
 */
export const useHostHref = () => {
  const openable = useContext(OpenableHostsContext)
  return useCallback(
    (hostId: string | null | undefined) =>
      hostId && openable.includes(hostId) ? pagePath('/admin/hosts/[hostId]', { hostId }) : null,
    [openable]
  )
}

/** The name of Rebroid's own machine, or null while it has none of its own or this account does not see it. */
export const useLocalHostName = () => useContext(LocalHostNameContext)

/** How many agents there are, or none while that is not known. */
export const useHostCount = () => Object.keys(useContext(HostColorsContext)).length

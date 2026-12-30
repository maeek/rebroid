'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { useReleaseStatus } from '@/shared/model/platform/release-status'

const NewReleaseContext = createContext<string | null>(null)

/** Reads whether there is a newer release of Rebroid. The shell mounts it for administrators only. */
export const ReleaseNoticeProvider = ({ polling, children }: { polling: boolean; children: ReactNode }) => {
  const { data } = useReleaseStatus({ enabled: polling })
  // Whoever turned the automatic checks off does not want to hear about it, also not of what was found before.
  const version = data?.updateAvailable && data.automatic.enabled ? (data.latest?.version ?? null) : null
  return <NewReleaseContext.Provider value={version}>{children}</NewReleaseContext.Provider>
}

/** The newer release to tell about, or null. */
export const useNewRelease = () => useContext(NewReleaseContext)

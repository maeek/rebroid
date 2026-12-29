'use client'

import { createContext, useContext, type ReactNode } from 'react'

/** The colour key of each agent by its host id. */
export type HostColors = Readonly<Record<string, string>>

const HostColorsContext = createContext<HostColors>({})

/** The colours are read once for the whole console, so every list draws an agent alike without asking for them. */
export const HostColorsProvider = ({ colors, children }: { colors: HostColors; children: ReactNode }) => (
  <HostColorsContext value={colors}>{children}</HostColorsContext>
)

export const useHostColor = (hostId: string | null | undefined): string | null =>
  useContext(HostColorsContext)[hostId ?? ''] ?? null

/** How many agents there are, or none while that is not known. */
export const useHostCount = () => Object.keys(useContext(HostColorsContext)).length

'use client'

import { createContext, use, useMemo, useState, type ReactNode } from 'react'
import type { SetupSettingsDraft } from '../pages/setup-settings/settings-draft'
import type { UsageSelection } from '../pages/usage-setup/usage-selection'

type SetupDraft = { selection: UsageSelection | null; settings: SetupSettingsDraft | null }

const SetupDraftContext = createContext<{
  draft: SetupDraft
  update: (change: Partial<SetupDraft>) => void
} | null>(null)

/** Keeps what was chosen while the administrator goes back and forth between the steps. Only the last one saves it. */
export const SetupDraftProvider = ({ children }: { children: ReactNode }) => {
  const [draft, setDraft] = useState<SetupDraft>({ selection: null, settings: null })
  const value = useMemo(
    () => ({ draft, update: (change: Partial<SetupDraft>) => setDraft(current => ({ ...current, ...change })) }),
    [draft]
  )
  return <SetupDraftContext value={value}>{children}</SetupDraftContext>
}

export const useSetupDraft = () => {
  const context = use(SetupDraftContext)
  if (!context) throw new Error('useSetupDraft needs a SetupDraftProvider.')
  return context
}

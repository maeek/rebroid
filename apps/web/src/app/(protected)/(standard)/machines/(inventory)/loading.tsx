'use client'

import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { enabledKinds } from '@/shared/model/machines/machine-kinds'
import { useShellUser } from '@/shared/model/shell-user-context'
import { MachineInventory } from './machine-inventory'

/** The shell knows what the account may add, so the actions of the page never come in late and move the list. */
export default function MachinesLoading() {
  const permitted = useShellUser()?.permittedKinds
  const { manifest, isFeatureEnabled } = useFeatureFlags()
  return <MachineInventory addable={manifest && permitted ? enabledKinds(permitted, isFeatureEnabled) : undefined} />
}

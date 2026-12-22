import 'server-only'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { addableKinds, type MachineAccount } from '@/shared/model/machines/machine-kinds'
import { loadFeatureFlags } from './features'

export const loadAddableKinds = async (account: MachineAccount) => {
  const flags = await loadFeatureFlags()
  return addableKinds(account, feature => isFeatureEffective(flags, feature))
}

import { getTranslations } from 'next-intl/server'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { newMachineDestination } from '@/shared/model/machines/machine-kinds'

/** The New machine destination the current account may use on Overview, or null when it can add none. */
export async function loadOverviewAddDevice() {
  const kinds = await loadAddableKinds(await getCurrentUserContext('api'))
  const href = newMachineDestination(kinds)
  if (!href) return null
  const t = await getTranslations('machines.add')
  return { href, label: t(kinds.length === 1 ? kinds[0] : 'any') }
}

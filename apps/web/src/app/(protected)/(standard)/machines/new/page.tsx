import { redirect } from 'next/navigation'
import { AddDeviceChooser } from '@/features/applications/pages/devices/add-device-chooser'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { newMachineDestination } from '@/shared/model/machines/machine-kinds'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new')

export default async function NewMachinePage() {
  const kinds = await loadAddableKinds(await getCurrentUserContext())
  if (kinds.length < 2) redirect(newMachineDestination(kinds) ?? pagePath('/machines'))
  return <AddDeviceChooser kinds={kinds} />
}

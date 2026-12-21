import { redirect } from 'next/navigation'
import { AddDeviceChooser } from '@/features/applications/pages/devices/add-device-chooser'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { canCreateVirtualMachines, resolveAddDeviceAccess } from '@/shared/model/applications/add-device-action'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { availableMachineKinds, newMachineDestination } from '@/shared/model/machines/machine-kinds'

export default async function NewMachinePage() {
  const [user, flags] = await Promise.all([getCurrentUserContext(), loadFeatureFlags()])
  const { canCreate, canEnroll } = resolveAddDeviceAccess(
    user.permissions,
    isFeatureEffective(flags, 'feature.external-devices'),
    isFeatureEffective(flags, 'feature.android')
  )
  const kinds = availableMachineKinds({
    android: canCreate,
    external: canEnroll,
    'virtual-machine': canCreateVirtualMachines(
      user.permissions,
      user.isPlatformAdmin,
      isFeatureEffective(flags, 'feature.virtual-machines')
    )
  })
  const destination = newMachineDestination(kinds)
  if (!destination) redirect('/machines')
  if (kinds.length === 1) redirect(destination)
  return <AddDeviceChooser kinds={kinds.map(kind => kind.id)} />
}

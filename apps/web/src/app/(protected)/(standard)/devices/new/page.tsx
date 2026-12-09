import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { CreateAppPageLoading } from '@/features/applications/create/create-app-page-loading'
import { CreateAppPageEntry } from '@/features/applications/pages/create-app/page-entry'
import { AddDeviceChooser } from '@/features/applications/pages/devices/add-device-chooser'
import { addDeviceAction } from '@/features/applications/pages/devices/inventory-model'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { hasPermission } from '@/shared/permissions/permissions'
export default async function AddDevicePage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [params, user, flags] = await Promise.all([searchParams, getCurrentUserContext(), loadFeatureFlags()])
  const canCreate = hasPermission(user.permissions, 'applications:create')
  const canEnroll =
    hasPermission(user.permissions, 'devices:enroll-external') &&
    !!flags?.features.some(flag => flag.key === 'feature.external-devices' && flag.effective)
  const kind = firstSearchParamValue(params.kind)
  if (kind === 'managed' || kind === 'external') {
    if (kind === 'managed' && canCreate)
      return (
        <Suspense fallback={<CreateAppPageLoading />}>
          <CreateAppPageEntry
            initialImage={firstSearchParamValue(params.image)}
            uploadedApkId={firstSearchParamValue(params.apk)}
          />
        </Suspense>
      )
    // Connecting a phone happens in a dialog over the inventory, so an old or new-tab link lands there.
    if (kind === 'external' && canEnroll) redirect('/devices?connect=external')
    redirect('/devices')
  }
  const action = addDeviceAction(canCreate, canEnroll)
  if (!action) redirect('/devices')
  if (action.href !== '/devices/new') redirect(action.href)
  return <AddDeviceChooser />
}

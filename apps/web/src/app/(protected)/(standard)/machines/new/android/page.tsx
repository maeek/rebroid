import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { CreateAppPageLoading } from '@/features/applications/create/create-app-page-loading'
import { CreateAppPageEntry } from '@/features/applications/pages/create-app/page-entry'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { resolveAddDeviceAccess } from '@/shared/model/applications/add-device-action'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { firstSearchParamValue } from '@/shared/model/search-params'
export default async function AddDevicePage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [params, user, flags] = await Promise.all([searchParams, getCurrentUserContext(), loadFeatureFlags()])
  const { canCreate, canEnroll } = resolveAddDeviceAccess(
    user.permissions,
    isFeatureEffective(flags, 'feature.external-devices'),
    isFeatureEffective(flags, 'feature.android')
  )
  const kind = firstSearchParamValue(params.kind)
  // Connecting a phone happens in a dialog over the inventory, so an old or new-tab link lands there.
  if (kind === 'external') redirect(canEnroll ? '/machines?connect=external' : '/machines')
  if (!canCreate) redirect('/machines')
  return (
    <Suspense fallback={<CreateAppPageLoading />}>
      <CreateAppPageEntry
        initialImage={firstSearchParamValue(params.image)}
        uploadedApkId={firstSearchParamValue(params.apk)}
        importKey={firstSearchParamValue(params.import)}
      />
    </Suspense>
  )
}

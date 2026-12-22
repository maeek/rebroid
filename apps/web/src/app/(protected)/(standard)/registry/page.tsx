import { redirect } from 'next/navigation'
import { registryApkList } from '@/features/applications/apks/pages/registry/registry-access'
import { readRegistryAccess } from '@/features/applications/apks/pages/registry/registry-page'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { pagePath } from '@/shared/navigation/path'

/** Sends on to the first registry page the sidebar lists for the account. */
export default async function Page() {
  const access = await readRegistryAccess()
  const apksListed = registryApkList(access) && isFeatureEffective(await loadFeatureFlags(), 'feature.android')
  redirect(pagePath(access.templates && !apksListed ? '/registry/templates' : '/registry/apks'))
}

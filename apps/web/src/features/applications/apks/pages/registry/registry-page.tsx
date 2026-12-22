import { redirect } from 'next/navigation'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { pagePath } from '@/shared/navigation/path'
import { hasPermission } from '@/shared/permissions/permissions'
import { OperatorApksLoading } from '../catalog/operator-loading'
import { OperatorApksPage } from '../catalog/operator-page'
import { ApkLibraryPageEntry } from '../library/page-entry'
import { hasRegistryAccess, registryAccess, registryApkList } from './registry-access'
import { RegistryApksFrame } from './registry-apks-frame'

/** What the account may see in the registry; people with none of it go back to their machines. */
export async function readRegistryAccess() {
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  const flags = await loadFeatureFlags()
  const access = registryAccess(
    permissions,
    isPlatformAdmin,
    Boolean(flags && isFeatureEffective(flags, 'feature.virtual-machines'))
  )
  if (!hasRegistryAccess(access)) redirect(pagePath('/machines'))
  return access
}

/** The APKs people can start devices from. Reviewers act on APKs from the same list. */
export async function RegistryApksPage() {
  const list = registryApkList(await readRegistryAccess())
  if (!list) redirect(pagePath('/registry/templates'))
  if (list === 'library') return <OperatorApksPage />
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  const canUpload = hasPermission(permissions, 'applications:upload-apk')
  return (
    <ApkLibraryPageEntry
      canUpload={canUpload}
      canPublish={canUpload && isPlatformAdmin}
    />
  )
}

/** Holds the list's place while it loads. */
export const RegistryApksLoading = () => (
  <RegistryApksFrame>
    <OperatorApksLoading />
  </RegistryApksFrame>
)

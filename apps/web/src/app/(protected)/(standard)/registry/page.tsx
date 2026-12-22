import { redirect } from 'next/navigation'
import { registryApkList } from '@/features/applications/apks/pages/registry/registry-access'
import { readRegistryAccess } from '@/features/applications/apks/pages/registry/registry-page'
import { pagePath } from '@/shared/navigation/path'

/** Sends on to the first registry page of the account. */
export default async function Page() {
  redirect(pagePath(registryApkList(await readRegistryAccess()) ? '/registry/apks' : '/registry/templates'))
}

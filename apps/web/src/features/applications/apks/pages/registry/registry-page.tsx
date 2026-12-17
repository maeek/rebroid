import { redirect } from 'next/navigation'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OperatorApksPage } from '../catalog/operator-page'
import { ApkLibraryPageEntry } from '../library/page-entry'
import { registryAccess, resolveRegistryView } from './registry-access'
import { RegistryViews } from './registry-views'

export async function RegistryPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  const access = registryAccess(permissions, isPlatformAdmin)
  const view = resolveRegistryView(access, (await searchParams).view)
  if (!view) redirect('/machines')
  const views = access.library && access.review ? <RegistryViews value={view} /> : null
  return view === 'review' ? <ApkLibraryPageEntry views={views} /> : <OperatorApksPage views={views} />
}

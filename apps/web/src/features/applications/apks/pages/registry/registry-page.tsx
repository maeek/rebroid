import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { OperatorApksPage } from '../catalog/operator-page'
import { ApkLibraryPageEntry } from '../library/page-entry'
import { registryAccess, registryViews, resolveRegistryView } from './registry-access'
import { RegistryViews, type RegistryView } from './registry-views'

/** The registry section to show and the switcher between the sections the account may open. */
export async function resolveRegistry(searchParams: Promise<{ view?: string | string[] }>) {
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  const flags = await loadFeatureFlags()
  const access = registryAccess(
    permissions,
    isPlatformAdmin,
    Boolean(flags && isFeatureEffective(flags, 'feature.virtual-machines'))
  )
  const view = resolveRegistryView(access, (await searchParams).view)
  if (!view) redirect('/machines')
  const allowed = registryViews(access)
  const views =
    allowed.length > 1 ? (
      <RegistryViews
        value={view}
        views={allowed}
      />
    ) : null
  return { view, views }
}

/** The APK sections of the registry. The route composes the virtual machine templates section. */
export function RegistryPage({ view, views }: { view: Exclude<RegistryView, 'templates'>; views: ReactNode }) {
  return view === 'review' ? <ApkLibraryPageEntry views={views} /> : <OperatorApksPage views={views} />
}

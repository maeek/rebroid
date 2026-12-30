import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { toShellUser } from '@/server/auth/shell-user'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { sectionNavigation } from '@/shared/navigation/navigation'
import { appPage, type AppPath } from '@/shared/navigation/pages'
import { sectionGlances } from './glances'
import { SectionPage } from './section-page'

/** The page that a group of the sidebar links to when none of its own pages is an overview. */
export const SectionPageEntry = async ({ page }: { page: AppPath }) => {
  const { feature } = appPage(page).area
  if (feature) await requireFeature(feature)
  const [user, manifest] = await Promise.all([getCurrentUser(), loadFeatureFlags()])
  const sections = sectionNavigation(page, toShellUser(user), key => isFeatureEffective(manifest, key))
  if (!sections.length) notFound()
  return (
    <SectionPage
      page={page}
      glances={sectionGlances(sections.map(({ href }) => href))}
    />
  )
}

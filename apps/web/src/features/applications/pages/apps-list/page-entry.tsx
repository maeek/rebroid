import { Suspense } from 'react'
import { AppsInventory } from '@/features/applications/list/apps-list'
import { AppsInventorySkeleton } from '@/features/applications/list/apps-page-skeleton'
import { AppsListHeader } from '@/features/applications/list/components/apps-list-header'
import { WorkflowShortcuts } from '@/features/shortcuts/workflow-shortcuts'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { hasPermission } from '@/shared/permissions/permissions'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { getAppsListPageData } from './page-data.server'

const AppsPageContent = async () => {
  const { apps, ...props } = await getAppsListPageData()
  return (
    <AppsInventory
      {...props}
      yourApps={apps}
    />
  )
}

const Header = async () => {
  const user = await getCurrentUserContext()
  return <AppsListHeader canCreate={hasPermission(user.permissions, 'applications:create')} />
}

export const AppsListPageEntry = () => (
  <StandardPage gridToolbar>
    <Suspense fallback={<AppsListHeader loading />}>
      <Header />
    </Suspense>
    <PageContent>
      <Suspense fallback={<AppsInventorySkeleton />}>
        <AppsPageContent />
      </Suspense>
      <WorkflowShortcuts scope='managed' />
    </PageContent>
  </StandardPage>
)

import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ActiveWorkflowRunsGrid } from './active-workflow-runs-grid'
import type { ActiveWorkflowRun } from '@/shared/contracts/active-workflow-run'

export const ActiveWorkflowRunsPage = ({
  runs = [],
  targets = {},
  loading = false
}: {
  runs?: ActiveWorkflowRun[]
  targets?: Record<string, string>
  loading?: boolean
}) => {
  const t = useTranslations('automationPages')
  return (
    <StandardPage gridToolbar>
      <PageHeader
        title={t('activeRuns.title')}
        description={t('activeRuns.description')}
        section={{ label: t('sections.automations') }}
      />
      <PageContent>
        <ActiveWorkflowRunsGrid
          runs={runs}
          targets={targets}
          loading={loading}
        />
      </PageContent>
    </StandardPage>
  )
}

export const ActiveWorkflowRunsUnavailable = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('automationPages')
  return (
    <PlatformRouteUnavailable
      title={t('activeRuns.title')}
      description={t('activeRuns.description')}
      section={{ label: t('sections.automations') }}
      requestId={requestId}
    />
  )
}

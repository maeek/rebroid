import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PlatformRouteUnavailable } from '@/shared/ui/page/platform-route-unavailable'
import { ActiveWorkflowRunsGrid } from './active-workflow-runs-grid'
import type { ActiveWorkflowRun } from '@/shared/contracts/active-workflow-run'
import type { WorkflowMachine } from '@/shared/contracts/automation'

export const ActiveWorkflowRunsPage = ({
  runs = [],
  targets = [],
  loading = false
}: {
  runs?: ActiveWorkflowRun[]
  targets?: WorkflowMachine[]
  loading?: boolean
}) => {
  const t = useTranslations('automationPages')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        page='/automations/runs/active'
        description={t('activeRuns.description')}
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
      page='/automations/runs/active'
      description={t('activeRuns.description')}
      requestId={requestId}
    />
  )
}

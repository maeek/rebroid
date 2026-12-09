'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { AutomationTracesSection } from '../../automations-page/traces/automation-traces-section'
import type {
  AutomationRunHistoryRow,
  WorkflowDeviceName,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'

export function AllRunsContent({
  targets = [],
  workflowNames = {},
  runs = [],
  total,
  nextCursor,
  gridQuery = {},
  loading = false
}: {
  targets?: WorkflowDeviceName[]
  workflowNames?: Record<string, string>
  runs?: AutomationRunHistoryRow[]
  total?: number
  nextCursor?: string | null
  gridQuery?: WorkflowRunHistoryQuery
  loading?: boolean
}) {
  const filtered = Boolean(gridQuery.q || gridQuery.status || gridQuery.targetDeviceId || gridQuery.trigger)
  const empty = !loading && !filtered && (total ?? runs.length) === 0
  const hasWorkflows = Object.keys(workflowNames).length > 0
  return (
    <AutomationTracesSection
      applications={targets}
      workflowNames={workflowNames}
      runs={runs}
      total={total}
      nextCursor={nextCursor}
      gridQuery={gridQuery}
      loading={loading}
      emptyState={
        empty ? (
          <DataGridEmptyState
            headingLevel={2}
            artwork='activity'
            artworkSize='page'
            title='No runs yet'
            description='Workflow runs appear here when they start. Open a run to see its steps and outcome.'
          />
        ) : undefined
      }
      renderPage={(toolbar, content) => (
        <StandardPage gridToolbar>
          <PageHeader
            title='All runs'
            section={{ label: 'Workflows', href: '/automations' }}
            breadcrumbTools={toolbar}
            actions={
              <>
                {empty && (
                  <Button asChild>
                    <Link href={hasWorkflows ? '/automations' : '/automations/create'}>
                      {hasWorkflows ? 'View workflows' : 'New workflow'}
                    </Link>
                  </Button>
                )}
              </>
            }
          />
          <PageContent>{content}</PageContent>
        </StandardPage>
      )}
    />
  )
}
export function AllRunsLoading() {
  const params = useSearchParams()
  return (
    <AllRunsContent
      loading
      gridQuery={{ q: params?.get('q') ?? undefined }}
    />
  )
}

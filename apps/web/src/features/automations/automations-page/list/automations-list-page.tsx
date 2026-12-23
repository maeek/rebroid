'use client'

import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { AutomationsTable } from './automations-table'
import { WorkflowHistoryRetentionControl } from './workflow-history-retention-control'
import type { AutomationsListPageProps } from '../editor/types'

export function AutomationsListPage({
  initialApplications,
  canRun,
  automationsPage,
  gridQuery,
  machineTypes,
  workflowHistoryRetention,
  canManageHistoryRetention = false,
  loading = false
}: AutomationsListPageProps) {
  const t = useTranslations('automationWorkflows')
  const createLabel = (
    <>
      <IconPlus className='size-4' />
      {t('list.newWorkflow')}
    </>
  )

  return (
    <AutomationsTable
      canRun={canRun}
      loading={loading}
      applications={initialApplications}
      automationsPage={automationsPage}
      gridQuery={gridQuery}
      machineTypes={machineTypes}
      renderPage={(toolbar, content) => (
        <StandardPage
          gridToolbar
          className='gap-2'
        >
          <CompactPageHeader
            page='/automations/workflows'
            description={t('list.description')}
            breadcrumbTools={toolbar}
            actions={
              <>
                {workflowHistoryRetention || (loading && canManageHistoryRetention) ? (
                  <WorkflowHistoryRetentionControl initial={workflowHistoryRetention ?? undefined} />
                ) : null}
                {loading ? (
                  <Button disabled>{createLabel}</Button>
                ) : (
                  <Button asChild>
                    <Link href={pagePath('/automations/workflows/new')}>{createLabel}</Link>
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

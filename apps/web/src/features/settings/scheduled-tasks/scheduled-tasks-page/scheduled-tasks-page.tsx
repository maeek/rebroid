'use client'

import { IconPlus } from '@tabler/icons-react'
import { Notice } from '@/components/ui/notice'
import { ScheduledTaskFormDialog } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-form-dialog'
import {
  ScheduledTasksProvider,
  useScheduledTasksControllerContext
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { ScheduledTasksTable } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-table'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import type { ScheduledTasksPageProps } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/types'

export function ScheduledTasksPage({ loading = false, ...props }: ScheduledTasksPageProps & { loading?: boolean }) {
  return (
    <ScheduledTasksProvider value={props}>
      <ScheduledTasksPageContent loading={loading} />
    </ScheduledTasksProvider>
  )
}

const summaryText = (total: number, enabled: number) => {
  const tasks = total === 1 ? '1 task' : `${total} tasks`
  return `${tasks} · ${enabled} scheduled · ${total - enabled} paused`
}

const ScheduledTasksPageContent = ({ loading }: { loading: boolean }) => {
  const controller = useScheduledTasksControllerContext()
  const { enabledCount, failedCount, tasks } = controller

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        inlineActions
        section={{ label: 'Administration' }}
        title='Maintenance tasks'
        description={
          loading
            ? 'Docker cleanup, data retention and integrity checks. Run any task now or on its schedule.'
            : `Docker cleanup, data retention and integrity checks. ${summaryText(tasks.length, enabledCount)}.`
        }
        actions={
          // Phones share the breadcrumb row with Filters, so the action keeps only its icon there.
          <PageHeaderActionButton
            icon={IconPlus}
            label='New task'
            disabled={loading}
            onClick={controller.openCreateForm}
          />
        }
      />
      <PageContent>
        {!loading && failedCount > 0 ? (
          <Notice
            tone='danger'
            title={
              failedCount === 1 ? '1 task failed on its last run' : `${failedCount} tasks failed on their last run`
            }
            description='Open the failed result in the Last run column to see what went wrong.'
          />
        ) : null}
        <ScheduledTasksTable loading={loading} />
      </PageContent>
      <ScheduledTaskFormDialog />
    </StandardPage>
  )
}

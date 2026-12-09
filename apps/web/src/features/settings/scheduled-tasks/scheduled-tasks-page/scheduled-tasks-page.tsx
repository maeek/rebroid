'use client'

import { IconPlus } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { ScheduledTaskFormDialog } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-task-form-dialog'
import {
  ScheduledTasksProvider,
  useScheduledTasksControllerContext
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { ScheduledTasksTable } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-table'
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
          <Button
            disabled={loading}
            onClick={controller.openCreateForm}
            // Phones share the breadcrumb row with Filters, so the action keeps only its icon there.
            className='max-sm:size-(--page-header-control-visual-size) max-sm:p-0 max-sm:has-[>svg]:px-0'
          >
            <IconPlus
              aria-hidden='true'
              className='size-4'
            />
            <span className='max-sm:sr-only'>New task</span>
          </Button>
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

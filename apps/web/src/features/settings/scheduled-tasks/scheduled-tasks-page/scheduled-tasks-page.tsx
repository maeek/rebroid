'use client'

import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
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

const ScheduledTasksPageContent = ({ loading }: { loading: boolean }) => {
  const t = useTranslations('settingsScheduledTasks.page')
  const tShell = useTranslations('shell.navigation.sections')
  const controller = useScheduledTasksControllerContext()
  const { enabledCount, failedCount, tasks } = controller

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        inlineActions
        section={{ label: tShell('administration') }}
        title={t('title')}
        description={
          loading
            ? t('description')
            : t('descriptionWithSummary', {
                total: tasks.length,
                enabled: enabledCount,
                paused: tasks.length - enabledCount
              })
        }
        actions={
          // Phones share the breadcrumb row with Filters, so the action keeps only its icon there.
          <PageHeaderActionButton
            icon={IconPlus}
            label={t('newTask')}
            disabled={loading}
            onClick={controller.openCreateForm}
          />
        }
      />
      <PageContent>
        {!loading && failedCount > 0 ? (
          <Notice
            tone='danger'
            title={t('failedTitle', { count: failedCount })}
            description={t('failedDescription')}
          />
        ) : null}
        <ScheduledTasksTable loading={loading} />
      </PageContent>
      <ScheduledTaskFormDialog />
    </StandardPage>
  )
}

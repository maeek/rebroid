import { type ReactNode } from 'react'
import { IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { pagePath, withHash } from '@/shared/navigation/path'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { AutomationGridFilterControls, automationGridFilterSummary } from '../shared/automation-grid-filter-controls'
import { allFilterValue } from '../shared/grid-query-utils'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import type { ApplicationName } from '@/shared/contracts/application'
import type { AutomationTriggersGridPage, AutomationTriggersGridQuery } from '@/shared/contracts/automation'

export const AutomationTriggersToolbar = ({
  renderPage,
  applications,
  tags,
  triggersPage,
  gridQuery,
  search,
  selectedCount,
  pending,
  disabled,
  onSearchChange,
  onSearchSubmit,
  onUpdateGrid,
  onDelete,
  onDisable,
  onEnable,
  onRun,
  children
}: {
  renderPage: DataGridPageLayout
  applications: ApplicationName[]
  tags: string[]
  triggersPage: AutomationTriggersGridPage
  gridQuery: AutomationTriggersGridQuery
  search: string
  selectedCount: number
  pending?: 'enable' | 'disable' | 'run' | 'delete' | null
  disabled?: boolean
  onSearchChange: (search: string) => void
  onSearchSubmit: (value: string) => void
  onUpdateGrid: (patch: Partial<AutomationTriggersGridQuery>) => void
  onDelete: () => void
  onDisable: () => void
  onEnable: () => void
  /** Runs the selected schedules now; left out when the account cannot run them. */
  onRun?: () => void
  children: ReactNode
}) => {
  const t = useTranslations('automationTriggers.toolbar')
  const tFilters = useTranslations('automationWorkflows.filters')
  return (
    <DataGridWorkspace
      renderPage={renderPage}
      search={{
        applied: gridQuery.q ?? '',
        value: search,
        placeholder: t('searchPlaceholder'),
        scope: 'schedules',
        items: () =>
          triggersPage.items.map(schedule => ({
            key: schedule.id,
            title: schedule.name,
            detail: schedule.description || t('searchDetail'),
            href: withHash(
              pagePath('/automations/workflows/[id]', { id: schedule.automationId }),
              `schedule-${schedule.id}`
            )
          })),
        onChange: onSearchChange,
        onSubmit: onSearchSubmit
      }}
      filter={{
        active: automationGridFilterSummary(tFilters, { applications, gridQuery, onUpdateGrid }),
        onReset: () =>
          onUpdateGrid({
            tag: undefined,
            targetDeviceId: undefined,
            enabled: undefined,
            status: undefined,
            lastRun: undefined,
            page: 1
          }),
        content: (
          <AutomationGridFilterControls
            applications={applications}
            gridQuery={gridQuery}
            onUpdateGrid={onUpdateGrid}
            tags={tags}
          >
            <FormField
              label={tFilters('state')}
              layout='vertical'
            >
              <Select
                value={gridQuery.enabled ?? allFilterValue}
                onValueChange={value =>
                  onUpdateGrid({
                    enabled: value === allFilterValue ? undefined : value,
                    page: 1
                  })
                }
              >
                <SelectTrigger className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={allFilterValue}>{t('anyState')}</SelectItem>
                  <SelectItem value='true'>{tFilters('enabled')}</SelectItem>
                  <SelectItem value='false'>{tFilters('disabled')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </AutomationGridFilterControls>
        )
      }}
      selection={{
        count: selectedCount,
        actions: (
          <>
            <MutationButton
              size='sm'
              variant='ghost'
              disabled={disabled}
              pending={pending === 'enable'}
              pendingLabel={t('enabling')}
              onClick={onEnable}
            >
              {t('enable')}
            </MutationButton>
            <MutationButton
              size='sm'
              variant='ghost'
              disabled={disabled}
              pending={pending === 'disable'}
              pendingLabel={t('disabling')}
              onClick={onDisable}
            >
              {t('disable')}
            </MutationButton>
            {onRun ? (
              <MutationButton
                size='sm'
                variant='ghost'
                disabled={disabled}
                pending={pending === 'run'}
                pendingLabel={t('starting')}
                onClick={onRun}
              >
                <IconPlayerPlayFilled className='size-4' />
                {t('runNow')}
              </MutationButton>
            ) : null}
            <Button
              size='sm'
              variant='danger-ghost'
              disabled={disabled}
              onClick={onDelete}
            >
              <IconTrash className='size-4' />
              {t('delete')}
            </Button>
          </>
        )
      }}
      disabled={disabled}
      refresh={
        <WorkflowListRefresh
          label={t('refresh')}
          version={triggersPage}
          disabled={disabled}
        />
      }
    >
      {children}
    </DataGridWorkspace>
  )
}

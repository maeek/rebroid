'use client'

import { createContext, useContext, useMemo, useRef } from 'react'
import { parseAutomationGridSort } from '@rebroid/core/automation/grid-sort'
import { IconPlus } from '@tabler/icons-react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { hasUnread } from '@/shared/model/workflows/missing-machines'
import { machinesByTarget, workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { DataGridPagination } from '@/shared/ui/data-grid/data-grid-pagination'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { TriggerSections } from '../run-limits/trigger-sections'
import { buildAutomationTagCatalog } from '../shared/automation-tags'
import { buildAutomationGridHref } from '../shared/grid-query-utils'
import { useAutomationGridPages } from '../shared/use-automation-grid-pages'
import { AutomationTriggerFormDialog } from './automation-trigger-form-dialog'
import { AutomationTriggersTable, EmptySchedules } from './automation-triggers-table'
import { AutomationTriggersToolbar } from './automation-triggers-toolbar'
import { scheduleMachines } from './schedule-machines'
import { useScheduleEditor } from './use-schedule-editor'
import { useScheduleMutations } from './use-schedule-mutations'
import type { AutomationTriggersPageProps } from '../editor/types'
import type { AutomationOption, AutomationTrigger, MissingMachines } from '@/shared/contracts/automation'

type InlineScheduleActions = {
  create: () => void
  edit: (schedule: AutomationTrigger) => void
  toggle: (schedule: AutomationTrigger, enabled: boolean) => Promise<void>
  remove: (schedule: AutomationTrigger) => void
  busy: boolean
}

const nothingMissing: MissingMachines = {}

const isForContainers = (workflow: AutomationOption) => workflowMachineType(workflow) === 'docker'

const InlineScheduleContext = createContext<InlineScheduleActions | null>(null)
export function useInlineScheduleActions() {
  const actions = useContext(InlineScheduleContext)
  if (!actions) throw new Error('Inline schedule controls require the schedule editor.')
  return actions
}

export function AutomationTriggersPage({
  inline,
  machines,
  initialAutomations,
  triggersPage,
  gridQuery: committedQuery,
  targetApps,
  hostedMachines,
  missing = nothingMissing,
  canRun = false,
  canCreateApp = false,
  loading = false
}: AutomationTriggersPageProps & { inline?: React.ReactNode }) {
  const t = useTranslations('automationTriggers.page')
  const createRequested = useSearchParams()?.get('create') === '1'
  const mutationPendingRef = useRef(false)
  const pages = useAutomationGridPages({
    endpoint: '/api/bff/automations/triggers',
    page: triggersPage,
    gridQuery: committedQuery,
    itemLabel: t('itemPlural')
  })
  const grid = useResourceGridController({
    items: pages.rows,
    gridQuery: committedQuery,
    pageSize: triggersPage.pageSize,
    parseSort: sort => parseAutomationGridSort(sort, 'triggers'),
    buildHref: input => buildAutomationGridHref(pagePath('/automations/schedules'), input),
    history: 'push'
  })
  const { selectedIds, selectedItems: selectedTriggers } = grid

  const automationById = useMemo(
    () => new Map(initialAutomations.map(automation => [automation.id, automation])),
    [initialAutomations]
  )
  const machineByTarget = useMemo(() => machinesByTarget(machines), [machines])
  const tOptions = useTranslations('automationTriggers.options')
  const choices = useMemo(
    () => scheduleMachines(tOptions, targetApps, hostedMachines),
    [tOptions, targetApps, hostedMachines]
  )
  const tagSuggestions = useMemo(
    () =>
      buildAutomationTagCatalog(triggersPage.facets.tags, [
        ...triggersPage.items.flatMap(trigger => trigger.tags),
        ...initialAutomations.flatMap(automation => automation.tags)
      ]),
    [triggersPage.facets.tags, triggersPage.items, initialAutomations]
  )
  const editor = useScheduleEditor({
    lookups: { automations: initialAutomations, machines: choices, missing, automationById },
    createRequested,
    loading,
    mutationPendingRef
  })
  const mutations = useScheduleMutations({
    triggers: triggersPage.items,
    selectedTriggers,
    deselectItems: grid.deselectItems,
    mutationPendingRef
  })
  const { form, baseline } = editor.state
  const { canCreate, openCreate, openEdit } = editor
  const { busyId, bulkPending, pendingDelete, setPendingDelete, toggleEnabled, updateSelectedEnabled } = mutations

  const { q, tag, status, targetDeviceId, enabled, lastRun } = committedQuery
  const filtered = Boolean(q || tag || status || targetDeviceId || enabled || (lastRun && lastRun !== 'all'))
  const empty = !loading && !filtered && triggersPage.total === 0
  const busy = loading || editor.saving || busyId !== null || bulkPending !== null

  return (
    <>
      {inline ? (
        <InlineScheduleContext.Provider
          value={{ create: () => openCreate(), edit: openEdit, toggle: toggleEnabled, remove: setPendingDelete, busy }}
        >
          {inline}
        </InlineScheduleContext.Provider>
      ) : (
        <AutomationTriggersToolbar
          machines={machines}
          tags={triggersPage.facets.tags}
          gridQuery={grid.query}
          search={grid.search}
          onSearchChange={grid.setSearch}
          onSearchSubmit={grid.onSearch}
          selectedCount={selectedTriggers.length}
          pending={bulkPending}
          disabled={busy}
          onUpdateGrid={grid.pushGridParams}
          onDelete={() => mutations.setBulkDeleteOpen(true)}
          onDisable={() => void updateSelectedEnabled(false)}
          onEnable={() => void updateSelectedEnabled(true)}
          onRun={canRun ? () => void mutations.runSelected() : undefined}
          triggersPage={triggersPage}
          renderPage={content => (
            <StandardPage
              gridToolbar
              className='gap-2'
            >
              <CompactPageHeader
                page='/automations/schedules'
                description={t('description')}
                actions={
                  <>
                    {canCreate || loading ? (
                      <Button
                        disabled={!canCreate || busy}
                        onClick={() => openCreate()}
                      >
                        <IconPlus className='size-4' />
                        {t('newSchedule')}
                      </Button>
                    ) : undefined}
                  </>
                }
              />

              <PageContent className='grid gap-4'>
                <TriggerSections
                  trigger='schedule'
                  current='list'
                />
                {content}
              </PageContent>
            </StandardPage>
          )}
        >
          {empty ? (
            <EmptySchedules
              missingMachines={
                choices.length === 0 &&
                !hasUnread(missing) &&
                initialAutomations.every(workflow => workflowMachineType(workflow) !== null)
              }
              missingWorkflows={initialAutomations.length === 0}
              containersOnly={!missing.docker && initialAutomations.every(isForContainers)}
              canCreateApp={canCreateApp}
            />
          ) : (
            <>
              <AutomationTriggersTable
                loading={loading}
                machineByTarget={machineByTarget}
                automationById={automationById}
                busyId={busyId}
                disabled={busy}
                selectedIds={selectedIds}
                sorting={grid.sorting}
                triggers={pages.rows}
                loadMore={pages.loadMore}
                triggerRuns={mutations.triggerRuns}
                onDelete={setPendingDelete}
                onEdit={openEdit}
                onRun={canRun ? mutations.runNow : undefined}
                onSelectedIdsChange={grid.setSelectedIds}
                onSortingChange={grid.onSortingChange}
                onToggleEnabled={toggleEnabled}
                toggleFeedback={mutations.toggleFeedback}
              />
              {pages.loadMore ? null : (
                <DataGridPagination
                  loading={loading}
                  totalItems={triggersPage.total}
                  pageIndex={triggersPage.page - 1}
                  pageSize={triggersPage.pageSize}
                  onPageIndexChange={grid.onPageIndexChange}
                  onPrefetchPage={grid.prefetchPage}
                />
              )}
            </>
          )}
        </AutomationTriggersToolbar>
      )}

      <ConfirmMutationDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete ? t('deleteTitle', { name: pendingDelete.name }) : t('deleteTitleFallback')}
        description={t('deleteDescription')}
        confirmLabel={t('deleteConfirm')}
        pendingLabel={t('deleting')}
        pending={Boolean(pendingDelete && busyId === pendingDelete.id)}
        onOpenChange={open => !open && setPendingDelete(null)}
        onConfirm={() => pendingDelete && void mutations.remove(pendingDelete)}
      />
      <ConfirmMutationDialog
        open={mutations.bulkDeleteOpen}
        title={t('bulkDeleteTitle', { count: selectedTriggers.length })}
        description={t('bulkDeleteDescription')}
        confirmLabel={t('bulkDeleteConfirm')}
        pendingLabel={t('deleting')}
        pending={bulkPending === 'delete'}
        onOpenChange={open => !open && mutations.setBulkDeleteOpen(false)}
        onConfirm={() => void mutations.deleteSelected()}
      />

      <ConfirmMutationDialog
        open={editor.state.discardOpen}
        onOpenChange={open => editor.dispatch({ type: 'discard-open-change', open })}
        title={t('discardTitle')}
        description={t('discardDescription')}
        cancelLabel={t('keepEditing')}
        confirmLabel={t('discardConfirm')}
        onConfirm={() => editor.dispatch({ type: 'close' })}
      />
      <AutomationTriggerFormDialog
        workflowFixed={Boolean(inline)}
        baseline={form?.id ? baseline : null}
        tagSuggestions={tagSuggestions}
        onUpdateWorkflow={editor.updateWorkflow}
        open={editor.state.open}
        onOpenChangeComplete={open => {
          if (!open) editor.dispatch({ type: 'closed' })
        }}
        machines={editor.machines}
        missing={missing}
        automations={initialAutomations}
        form={form}
        saving={editor.saving}
        selectedMachine={editor.selectedMachine}
        onOpenChange={editor.requestOpenChange}
        onSave={() => void editor.save()}
        onUpdateForm={update => editor.dispatch({ type: 'update', update })}
        onUpdateMachine={editor.updateMachine}
      />
    </>
  )
}

'use client'

import { createContext, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { parseAutomationGridSort } from '@rebroid/automation-core/grid-sort'
import { IconPlus } from '@tabler/icons-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import {
  createAutomationTriggerAction,
  deleteAutomationTriggerAction,
  runAutomationTriggerAction,
  updateAutomationTriggerAction
} from '@/server/orchestrator/automations/automation-trigger-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { successfulBulkIds, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { DataGridPagination } from '@/shared/ui/data-grid/data-grid-pagination'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { buildAutomationTagCatalog } from '../shared/automation-tags'
import { buildAutomationGridHref } from '../shared/grid-query-utils'
import { TriggerTypeNavigation } from '../shared/trigger-type-navigation'
import { useAutomationGridPages } from '../shared/use-automation-grid-pages'
import { AutomationTriggerFormDialog } from './automation-trigger-form-dialog'
import {
  applyTriggerTargetApplication,
  applyTriggerWorkflow,
  editTriggerFormState,
  newTriggerFormState,
  triggerFormSavePayload,
  triggerFormUpdatePayload
} from './automation-triggers-page-model'
import { AutomationTriggersTable, EmptySchedules } from './automation-triggers-table'
import { AutomationTriggersToolbar } from './automation-triggers-toolbar'
import type { TriggerFormState } from './automation-trigger-types'
import type { AutomationTriggersPageProps } from '../editor/types'
import type { AutomationRun, AutomationTrigger } from '@/shared/contracts/automation'

function scheduleDraftValues(form: TriggerFormState) {
  return {
    ...form,
    external: Boolean(form.external),
    inputs: form.inputs ?? {},
    configuredSecrets: form.configuredSecrets ?? [],
    secretChanges: form.secretChanges ?? {}
  }
}

export type InlineScheduleActions = {
  create: () => void
  edit: (schedule: AutomationTrigger) => void
  toggle: (schedule: AutomationTrigger, enabled: boolean) => Promise<void>
  remove: (schedule: AutomationTrigger) => void
  busy: boolean
}

const InlineScheduleContext = createContext<InlineScheduleActions | null>(null)
export function useInlineScheduleActions() {
  const actions = useContext(InlineScheduleContext)
  if (!actions) throw new Error('Inline schedule controls require the schedule editor.')
  return actions
}

export function AutomationTriggersPage({
  inline,
  initialApplications,
  initialAutomations,
  triggersPage,
  gridQuery: committedQuery,
  targetApps,
  canRun = false,
  canCreateApp = false,
  loading = false
}: AutomationTriggersPageProps & { inline?: React.ReactNode }) {
  const router = useRouter()
  const createRequested = useSearchParams()?.get('create') === '1'
  const [form, setForm] = useState<TriggerFormState | null>(null)
  const [baselineForm, setBaselineForm] = useState<TriggerFormState | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const toggleFeedback = useImmediateSave()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [triggerRuns, setTriggerRuns] = useState<ReadonlyMap<string, AutomationRun | null>>(() => new Map())
  const enqueuingTriggers = useRef(new Set<string>())
  const mutationPending = useRef(false)
  const [bulkPending, setBulkPending] = useState<'enable' | 'disable' | 'delete' | null>(null)
  const [saving, setSaving] = useState(false)
  const pages = useAutomationGridPages({
    endpoint: '/api/bff/automations/triggers',
    page: triggersPage,
    gridQuery: committedQuery,
    itemLabel: 'schedules'
  })
  const grid = useResourceGridController({
    items: pages.rows,
    gridQuery: committedQuery,
    pageSize: triggersPage.pageSize,
    parseSort: sort => parseAutomationGridSort(sort, 'triggers'),
    buildHref: input => buildAutomationGridHref('/automations/triggers', input),
    history: 'push'
  })
  const { selectedIds, selectedItems: selectedTriggers } = grid
  const [pendingDelete, setPendingDelete] = useState<AutomationTrigger | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  useEffect(() => {
    setTriggerRuns(current => {
      const observed = triggersPage.items.filter(trigger => {
        const receipt = current.get(trigger.id)
        return receipt && (trigger.lastRunId === receipt.id || (trigger.lastRunAt ?? '') > receipt.createdAt)
      })
      if (observed.length === 0) return current
      const next = new Map(current)
      for (const trigger of observed) next.delete(trigger.id)
      return next
    })
  }, [triggersPage.items])

  const automationById = useMemo(
    () => new Map(initialAutomations.map(automation => [automation.id, automation])),
    [initialAutomations]
  )
  const applicationById = useMemo(
    () => new Map(initialApplications.map(application => [application.id, application])),
    [initialApplications]
  )
  const targetById = useMemo(() => new Map(targetApps.map(app => [app.id, app])), [targetApps])
  const selectedApplication = form ? targetById.get(form.targetDeviceId) : undefined
  const tagSuggestions = useMemo(
    () =>
      buildAutomationTagCatalog(triggersPage.facets.tags, [
        ...triggersPage.items.flatMap(trigger => trigger.tags),
        ...initialAutomations.flatMap(automation => automation.tags)
      ]),
    [triggersPage.facets.tags, triggersPage.items, initialAutomations]
  )
  const canCreate = initialAutomations.length > 0 && targetApps.length > 0

  const openCreate = (workflowId?: string) => {
    if (!canCreate || (workflowId && !automationById.has(workflowId))) {
      const missingWorkflow = !initialAutomations.length || (workflowId && !automationById.has(workflowId))
      toast({
        title: 'Cannot create schedule',
        description: missingWorkflow
          ? 'Choose an available workflow before scheduling it.'
          : 'Add a target device you own before scheduling this workflow.',
        variant: 'warning'
      })
      return
    }
    const defaultWorkflowId = initialAutomations.length === 1 ? initialAutomations[0].id : ''
    const automation = automationById.get(workflowId ?? defaultWorkflowId)
    const app = targetApps.length === 1 ? targetApps[0] : undefined

    const next = newTriggerFormState({ automation, app })
    setForm(next)
    setBaselineForm(next)
    setFormOpen(true)
  }

  const openFromShortcut = useEffectEvent(() => {
    const url = new URL(window.location.href)
    const workflowId = url.searchParams.get('workflow') ?? undefined
    url.searchParams.delete('create')
    url.searchParams.delete('workflow')
    window.history.replaceState(null, '', url)
    openCreate(workflowId)
  })

  useEffect(() => {
    if (createRequested && !loading && !saving && !formOpen) openFromShortcut()
  }, [createRequested, loading, saving, formOpen])

  const openEdit = (trigger: AutomationTrigger) => {
    const app = targetById.get(trigger.targetDeviceId)
    const next = editTriggerFormState({ trigger, app })
    setForm(next)
    setBaselineForm(next)
    setFormOpen(true)
  }

  const updateTargetApplication = (targetDeviceId: string) => {
    const app = targetById.get(targetDeviceId)
    setForm(current =>
      current
        ? applyTriggerTargetApplication(
            current,
            targetDeviceId,
            app,
            automationById.get(current.automationId),
            targetById.get(current.targetDeviceId)
          )
        : current
    )
  }

  const updateWorkflow = (automationId: string) => {
    setForm(current =>
      current
        ? applyTriggerWorkflow(
            current,
            automationById.get(automationId),
            automationById.get(current.automationId),
            targetById.get(current.targetDeviceId)
          )
        : current
    )
  }

  const save = async () => {
    if (!form || mutationPending.current) return
    if (form.id && !baselineForm) return
    if (!automationById.has(form.automationId) || !selectedApplication) return
    mutationPending.current = true
    setSaving(true)
    try {
      if (form.id && baselineForm) {
        unwrapActionResult(await updateAutomationTriggerAction(form.id, triggerFormUpdatePayload(form, baselineForm)))
      } else {
        unwrapActionResult(await createAutomationTriggerAction(triggerFormSavePayload(form)))
      }
      setFormOpen(false)
      router.refresh()
      toast({ title: form.id ? 'Schedule updated' : 'Schedule created', variant: 'success' })
    } catch (error) {
      toast({
        title: 'Could not save schedule',
        description: getDisplayErrorMessage(error),
        variant: 'danger'
      })
    } finally {
      mutationPending.current = false
      setSaving(false)
    }
  }

  const toggleEnabled = async (trigger: AutomationTrigger, enabled: boolean) => {
    if (mutationPending.current) return
    mutationPending.current = true
    setBusyId(trigger.id)
    try {
      await toggleFeedback.save(trigger.id, async () => {
        unwrapActionResult(await updateAutomationTriggerAction(trigger.id, { enabled }))
        router.refresh()
      })
    } catch (error) {
      toast({
        title: 'Could not update schedule',
        description: getDisplayErrorMessage(error),
        variant: 'danger'
      })
    } finally {
      mutationPending.current = false
      setBusyId(null)
    }
  }

  const runNow = async (trigger: AutomationTrigger) => {
    if (mutationPending.current || enqueuingTriggers.current.has(trigger.id)) return
    const previousRun = triggerRuns.get(trigger.id)
    enqueuingTriggers.current.add(trigger.id)
    setTriggerRuns(current => new Map(current).set(trigger.id, null))
    try {
      const run = unwrapActionResult(await runAutomationTriggerAction(trigger.id))
      setTriggerRuns(current => new Map(current).set(trigger.id, run))
      router.refresh()
    } catch (error) {
      setTriggerRuns(current => {
        const next = new Map(current)
        if (previousRun) next.set(trigger.id, previousRun)
        else next.delete(trigger.id)
        return next
      })
      toast({
        title: 'Could not start scheduled run',
        description: getDisplayErrorMessage(error),
        variant: 'danger'
      })
    } finally {
      enqueuingTriggers.current.delete(trigger.id)
    }
  }

  const remove = async (trigger: AutomationTrigger) => {
    if (mutationPending.current) return
    mutationPending.current = true
    setBusyId(trigger.id)
    try {
      unwrapActionResult(await deleteAutomationTriggerAction(trigger.id))
      grid.deselectItems(new Set([trigger.id]))
      setPendingDelete(null)
      router.refresh()
      toast({ title: 'Schedule deleted', variant: 'success' })
    } catch (error) {
      toast({
        title: 'Could not delete schedule',
        description: getDisplayErrorMessage(error),
        variant: 'danger'
      })
    } finally {
      mutationPending.current = false
      setBusyId(null)
    }
  }

  const updateSelectedEnabled = async (enabled: boolean) => {
    if (mutationPending.current || selectedTriggers.length === 0) return
    mutationPending.current = true
    setBulkPending(enabled ? 'enable' : 'disable')
    try {
      const results = await Promise.allSettled(
        selectedTriggers.map(trigger => updateAutomationTriggerAction(trigger.id, { enabled }))
      )
      const updated = successfulBulkIds(selectedTriggers, results)
      grid.deselectItems(updated)
      router.refresh()
      toast({
        variant: 'success',
        ...summarizeBulkResults(
          results,
          enabled ? 'Selected schedules enabled' : 'Selected schedules disabled',
          'Some schedules could not be updated'
        )
      })
    } finally {
      mutationPending.current = false
      setBulkPending(null)
    }
  }

  const deleteSelected = async () => {
    if (mutationPending.current || selectedTriggers.length === 0) return
    mutationPending.current = true
    setBulkPending('delete')
    try {
      const items = selectedTriggers
      const results = await Promise.allSettled(items.map(trigger => deleteAutomationTriggerAction(trigger.id)))
      const deletedIds = successfulBulkIds(items, results)
      grid.deselectItems(deletedIds)
      setBulkDeleteOpen(false)
      router.refresh()
      toast({
        variant: 'success',
        ...summarizeBulkResults(results, 'Selected schedules deleted', 'Some schedules could not be deleted')
      })
    } finally {
      mutationPending.current = false
      setBulkPending(null)
    }
  }

  const { q, tag, status, targetDeviceId, enabled, lastRun } = committedQuery
  const filtered = Boolean(q || tag || status || targetDeviceId || enabled || (lastRun && lastRun !== 'all'))
  const empty = !loading && !filtered && triggersPage.total === 0
  const busy = loading || saving || busyId !== null || bulkPending !== null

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
          applications={initialApplications}
          tags={triggersPage.facets.tags}
          gridQuery={grid.query}
          search={grid.search}
          onSearchChange={grid.setSearch}
          onSearchSubmit={grid.onSearch}
          selectedCount={selectedTriggers.length}
          pending={bulkPending}
          disabled={busy}
          onUpdateGrid={grid.pushGridParams}
          onDelete={() => setBulkDeleteOpen(true)}
          onDisable={() => void updateSelectedEnabled(false)}
          onEnable={() => void updateSelectedEnabled(true)}

          triggersPage={triggersPage}
          renderPage={(toolbar, content) => (
            <StandardPage gridToolbar>
              <CompactPageHeader
                section={{ label: 'Automations' }}
                title='Schedules'
                description='Run a workflow automatically on a target device.'
                breadcrumbTools={toolbar}
                actions={
                  <>
                    {canCreate || loading ? (
                      <Button
                        disabled={!canCreate || busy}
                        onClick={() => openCreate()}
                      >
                        <IconPlus className='size-4' />
                        New schedule
                      </Button>
                    ) : undefined}
                  </>
                }
              />

              <PageContent className='grid gap-4'>
                <TriggerTypeNavigation page='schedules' />
                {content}
              </PageContent>
            </StandardPage>
          )}
        >
          {empty ? (
            <EmptySchedules
              missingApps={targetApps.length === 0}
              missingWorkflows={initialAutomations.length === 0}
              canCreateApp={canCreateApp}
            />
          ) : (
            <>
              <AutomationTriggersTable
                loading={loading}
                applicationById={applicationById}
                automationById={automationById}
                busyId={busyId}
                disabled={busy}
                selectedIds={selectedIds}
                sorting={grid.sorting}
                triggers={pages.rows}
                loadMore={pages.loadMore}
                triggerRuns={triggerRuns}
                onDelete={setPendingDelete}
                onDeleteSelected={() => setBulkDeleteOpen(true)}
                onDisableSelected={() => updateSelectedEnabled(false)}
                onEdit={openEdit}
                onEnableSelected={() => updateSelectedEnabled(true)}
                onRun={canRun ? runNow : undefined}
                onSelectedIdsChange={grid.setSelectedIds}
                onSortingChange={grid.onSortingChange}
                onToggleEnabled={toggleEnabled}
                toggleFeedback={toggleFeedback}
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
        title={`Delete ${pendingDelete?.name ?? 'schedule'}?`}
        description='Automatic runs from this schedule will stop.'
        confirmLabel='Delete schedule'
        pendingLabel='Deleting…'
        pending={Boolean(pendingDelete && busyId === pendingDelete.id)}
        onOpenChange={open => !open && setPendingDelete(null)}
        onConfirm={() => pendingDelete && void remove(pendingDelete)}
      />
      <ConfirmMutationDialog
        open={bulkDeleteOpen}
        title={`Delete ${selectedTriggers.length} selected schedules?`}
        description='Automatic runs from these schedules will stop.'
        confirmLabel='Delete schedules'
        pendingLabel='Deleting…'
        pending={bulkPending === 'delete'}
        onOpenChange={open => !open && setBulkDeleteOpen(false)}
        onConfirm={() => void deleteSelected()}
      />

      <ConfirmMutationDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title='Discard schedule draft?'
        description='Your changes to this schedule will be lost.'
        cancelLabel='Keep editing'
        confirmLabel='Discard draft'
        onConfirm={() => {
          setDiscardOpen(false)
          setFormOpen(false)
        }}
      />
      <AutomationTriggerFormDialog
        workflowFixed={Boolean(inline)}
        baseline={form?.id ? baselineForm : null}
        tagSuggestions={tagSuggestions}
        onUpdateWorkflow={updateWorkflow}
        open={formOpen}
        onOpenChangeComplete={open => {
          if (!open) setForm(null)
        }}
        applications={targetApps}
        automations={initialAutomations}
        form={form}
        saving={saving}
        selectedApplication={selectedApplication}
        onOpenChange={open => {
          if (saving) return
          if (
            !open &&
            form &&
            baselineForm &&
            !fieldValuesEqual(scheduleDraftValues(form), scheduleDraftValues(baselineForm))
          )
            setDiscardOpen(true)
          else setFormOpen(open)
        }}
        onSave={() => void save()}
        onUpdateForm={updater => setForm(current => (current ? updater(current) : current))}
        onUpdateTargetApplication={updateTargetApplication}
      />
    </>
  )
}

'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { IconShieldCheck } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  applyNetworkPolicyAction,
  reconcileNetworkPoliciesAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { outboundAccessMode, type OutboundAccessMode } from '@/shared/model/network/outbound-policy'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import {
  DataGridFilterSelect,
  dataGridFilterChips,
  dataGridFilterValueOptions
} from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import {
  firewallSearchText,
  firewallPolicyEnforcement,
  filterFirewallApplications,
  mergeFirewallApplications,
  selectedFirewallApplicationsFromIds,
  sortFirewallApplications
} from '../model/firewall-settings-model'
import { useFirewallPolicyColumns } from '../ui/firewall-policy-columns'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { SortingState } from '@tanstack/react-table'

const accessModes = ['approved', 'internet', 'unrestricted'] as const satisfies readonly OutboundAccessMode[]

const isAccessMode = (value: string): value is OutboundAccessMode => accessModes.some(mode => mode === value)

const matchesAccess = (application: FirewallPolicyApplication, filter: string) =>
  filter === 'all' || outboundAccessMode(application.network.policy) === filter

export const FirewallSettings = ({
  initialApplications,
  loading = false
}: {
  initialApplications: FirewallPolicyApplication[]
  loading?: boolean
}) => {
  const t = useTranslations('platformFirewall')
  const columns = useFirewallPolicyColumns()
  const failureText = useFailureText()
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const mutationPending = useRef(false)
  const [snapshot, setSnapshot] = useState(initialApplications)
  const [applications, setApplications] = useState(initialApplications)
  const [reconciling, setReconciling] = useState(false)
  const busy = reconciling || refreshing
  const syncDisabled = busy || applications.length === 0
  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const [accessFilter, setAccessFilter] = useState('all')
  const [runtimeFilter, setRuntimeFilter] = useState('all')
  const [enforcementFilter, setEnforcementFilter] = useState('all')
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  if (snapshot !== initialApplications) {
    setSnapshot(initialApplications)
    setApplications(initialApplications)
  }

  const candidates = useMemo(
    () =>
      applications.filter(application => {
        if (!matchesAccess(application, accessFilter)) return false
        if (runtimeFilter !== 'all' && application.status.currentStatus !== runtimeFilter) return false
        if (enforcementFilter !== 'all' && firewallPolicyEnforcement(application).label !== enforcementFilter)
          return false
        return true
      }),
    [applications, accessFilter, enforcementFilter, runtimeFilter]
  )
  const { rows: filteredApplications, searchItems } = useLocalGridSearch(candidates, submittedSearch, application => ({
    key: application.id,
    title: application.name,
    detail: firewallPolicyEnforcement(application).label,
    keywords: firewallSearchText(application),
    href: appResourceHref(application.id, 'network')
  }))
  const sortedApplications = useMemo(
    () => sortFirewallApplications(filteredApplications, sorting),
    [filteredApplications, sorting]
  )
  const { selectedIds, setSelectedIds } = useRowSelection(sortedApplications)
  const selectedApplications = selectedFirewallApplicationsFromIds(sortedApplications, selectedIds)

  const syncRules = async (targets: 'all' | FirewallPolicyApplication[]) => {
    if (mutationPending.current || refreshing) return
    mutationPending.current = true
    setReconciling(true)
    try {
      if (targets === 'all') {
        await reconcileNetworkPoliciesAction()
        startRefresh(() => router.refresh())
        toast({
          title: t('sync.allSynced'),
          description: t('sync.allSyncedDescription'),
          variant: 'success'
        })
        return
      }
      const results = await Promise.allSettled(
        targets.map(async application => {
          const updated = unwrapActionResult(await applyNetworkPolicyAction(application.id))
          return {
            ...updated,
            ownerUsername: updated.ownerUserId === application.ownerUserId ? application.ownerUsername : undefined
          }
        })
      )
      const updated = results.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []))
      const failedIds = new Set(
        targets
          .filter((_, index) => {
            const result = results[index]
            if (result?.status !== 'fulfilled') return true
            const { tone } = firewallPolicyEnforcement(result.value)
            return tone === 'danger' || tone === 'warning'
          })
          .map(application => application.id)
      )
      const failedUpdates = updated.filter(application => failedIds.has(application.id))
      if (failedUpdates.some(application => !matchesAccess(application, accessFilter))) setAccessFilter('all')
      if (
        runtimeFilter !== 'all' &&
        failedUpdates.some(application => application.status.currentStatus !== runtimeFilter)
      ) {
        setRuntimeFilter('all')
      }
      if (
        enforcementFilter !== 'all' &&
        failedUpdates.some(application => firewallPolicyEnforcement(application).label !== enforcementFilter)
      ) {
        setEnforcementFilter('all')
      }
      if (filterFirewallApplications(failedUpdates, submittedSearch).length !== failedUpdates.length) {
        setSearch('')
        setSubmittedSearch('')
      }
      setApplications(current => mergeFirewallApplications(current, updated))
      setSelectedIds(failedIds)
      const syncedCount = targets.length - failedIds.size
      toast(
        failedIds.size > 0
          ? {
              title: t('sync.partialTitle'),
              description: t('sync.partialDescription', { synced: syncedCount, failed: failedIds.size }),
              variant: 'danger'
            }
          : { title: t('sync.selectedSynced'), variant: 'success' }
      )
    } catch (error) {
      toast({
        title: t('sync.failed'),
        ...failureText.toastFields(error, t('sync.failedFallback')),
        variant: 'danger'
      })
    } finally {
      mutationPending.current = false
      setReconciling(false)
    }
  }

  return (
    <DataGridWorkspace
      sectionTitle={t('grid.sectionTitle')}
      search={{
        value: search,
        applied: submittedSearch,
        scope: 'policies',
        placeholder: t('grid.search'),
        items: searchItems,
        onChange: setSearch,
        onSubmit: value => setSubmittedSearch(value.trim())
      }}
      filter={{
        content: (
          <>
            <DataGridFilterSelect
              label={t('grid.accessFilter')}
              value={accessFilter}
              onChange={setAccessFilter}
              allLabel={t('grid.anyAccess')}
              options={accessModes.map(value => ({ value, label: t(`access.${value}`) }))}
            />
            <DataGridFilterSelect
              label={t('grid.runtimeFilter')}
              value={runtimeFilter}
              onChange={setRuntimeFilter}
              allLabel={t('grid.anyRuntime')}
              options={dataGridFilterValueOptions(
                new Set(applications.map(application => application.status.currentStatus))
              )}
            />
            <DataGridFilterSelect
              label={t('grid.enforcementFilter')}
              value={enforcementFilter}
              onChange={setEnforcementFilter}
              allLabel={t('grid.anyEnforcement')}
              options={dataGridFilterValueOptions(
                new Set(applications.map(application => firewallPolicyEnforcement(application).label))
              )}
            />
          </>
        ),
        active: dataGridFilterChips([
          {
            id: 'access',
            label: t('grid.accessChip'),
            value: accessFilter,
            valueLabel: isAccessMode(accessFilter) ? t(`access.${accessFilter}`) : undefined,
            onClear: () => setAccessFilter('all')
          },
          { id: 'runtime', label: t('grid.runtimeChip'), value: runtimeFilter, onClear: () => setRuntimeFilter('all') },
          {
            id: 'enforcement',
            label: t('grid.enforcementChip'),
            value: enforcementFilter,
            onClear: () => setEnforcementFilter('all')
          }
        ]),
        onReset: () => {
          setAccessFilter('all')
          setRuntimeFilter('all')
          setEnforcementFilter('all')
        }
      }}
      selection={{ count: selectedApplications.length }}
      disabled={busy}
      actions={
        <MutationButton
          type='button'
          variant='secondary'
          disabled={loading || syncDisabled}
          pending={reconciling}
          pendingLabel={t('sync.pending')}
          onClick={() => void syncRules(selectedApplications.length ? selectedApplications : 'all')}
        >
          <IconShieldCheck className='size-4' />
          {selectedApplications.length ? t('sync.selected', { count: selectedApplications.length }) : t('sync.all')}
        </MutationButton>
      }
    >
      <DataGrid
        fillPage
        columns={columns}
        loading={loading ? { rowCount: 4, selectable: true, rowMenu: false } : false}
        data={sortedApplications}
        virtualized={{
          label: t('grid.rowsLabel'),
          resetKey: JSON.stringify([submittedSearch, accessFilter, runtimeFilter, enforcementFilter])
        }}
        getRowId={application => application.id}
        sorting={sorting}
        onSortingChange={setSorting}
        selection={{
          disabled: busy,
          selectAllLimit: 100,
          selectedIds,
          onSelectedIdsChange: setSelectedIds
        }}
        minWidth='64rem'
        emptyState={
          <DataGridEmptyState
            artwork='network'
            title={t('grid.emptyTitle')}
            description={t('grid.emptyDescription')}
          />
        }
      />
    </DataGridWorkspace>
  )
}

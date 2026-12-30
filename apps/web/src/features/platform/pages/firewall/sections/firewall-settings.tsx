'use client'

import { useMemo, useState, useTransition } from 'react'
import { IconPencil, IconShieldCheck } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  applyNetworkPoliciesAction,
  reconcileNetworkPoliciesAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import {
  outboundAccessMode,
  outboundEnforcementIds,
  outboundEnforcementLabel,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import {
  DataGridFilterSelect,
  dataGridFilterChips,
  dataGridFilterValueOptions
} from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { needsRefreshAfterBulk, reportBulkResults, runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import {
  firewallSearchText,
  firewallPolicyEnforcement,
  filterFirewallApplications,
  mergeFirewallApplications
} from '../model/firewall-settings-model'
import { useFirewallPolicyColumns } from '../ui/firewall-policy-columns'
import type { BulkItemResult } from '@/shared/actions/bulk-action-results'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'

const firstOrder = [{ id: 'name', desc: false }]

const accessModes = ['approved', 'internet', 'unrestricted'] as const satisfies readonly OutboundAccessMode[]

const isAccessMode = (value: string): value is OutboundAccessMode => accessModes.some(mode => mode === value)

const matchesAccess = (application: FirewallPolicyApplication, filter: string) =>
  filter === 'all' || outboundAccessMode(application.network.policy) === filter

/** Applying a policy can succeed without the firewall confirming it, which counts as a failure here. */
const confirmedEnforcement = (
  result: BulkItemResult<FirewallPolicyApplication>,
  reasons: Record<'danger' | 'warning', string>
): typeof result => {
  if (!('ok' in result) || !result.ok) return result
  const { tone } = firewallPolicyEnforcement(result.data)
  if (tone !== 'danger' && tone !== 'warning') return result
  const reported = tone === 'danger' ? result.data.network.policy.result?.message : undefined
  return { status: 'rejected', reason: new Error(reported ?? reasons[tone]) }
}

const filterChoices = { access: accessModes, runtime: null, enforcement: outboundEnforcementIds }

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
  const [snapshot, setSnapshot] = useState(initialApplications)
  const [applications, setApplications] = useState(initialApplications)
  const { run, pending: reconciling } = useAction()
  const busy = reconciling || refreshing
  const syncDisabled = busy || applications.length === 0
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  const { access: accessFilter, runtime: runtimeFilter, enforcement: enforcementFilter } = filters
  if (snapshot !== initialApplications) {
    setSnapshot(initialApplications)
    setApplications(initialApplications)
  }

  const candidates = useMemo(
    () =>
      applications.filter(application => {
        if (!matchesAccess(application, accessFilter)) return false
        if (runtimeFilter !== 'all' && application.status.currentStatus !== runtimeFilter) return false
        if (enforcementFilter !== 'all' && firewallPolicyEnforcement(application).id !== enforcementFilter) return false
        return true
      }),
    [applications, accessFilter, enforcementFilter, runtimeFilter]
  )
  const { rows, search, clearSearch } = useAddressGridSearch(candidates, application => ({
    key: application.id,
    title: application.name,
    detail: firewallPolicyEnforcement(application).label,
    keywords: firewallSearchText(application),
    href: appResourceHref(application.id, 'network')
  }))
  const { selectedIds, selected: selectedApplications, setSelectedIds } = useRowSelection(rows)
  const enforcementOptions = Array.from(
    new Set(applications.map(application => firewallPolicyEnforcement(application).id)),
    value => ({ value, label: outboundEnforcementLabel(value) })
  )
  const syncLabel = t('sync.selected', { count: selectedApplications.length })

  const refreshPage = () => startRefresh(() => router.refresh())

  const syncAll = async () => {
    try {
      await reconcileNetworkPoliciesAction()
      refreshPage()
      toast({
        title: t('sync.allSynced'),
        description: t('sync.allSyncedDescription'),
        variant: 'success'
      })
    } catch (error) {
      toast({
        title: t('sync.failed'),
        ...failureText.toastFields(error, t('sync.failedFallback')),
        variant: 'danger'
      })
    }
  }

  const syncSelected = async (targets: FirewallPolicyApplication[]) => {
    const results = await runBulkItems(targets, items => applyNetworkPoliciesAction(items.map(({ id }) => id)))
    const updated = results.flatMap((result, index) => {
      if (!('ok' in result) || !result.ok) return []
      const { ownerUserId, ownerUsername } = targets[index]
      return [{ ...result.data, ownerUsername: result.data.ownerUserId === ownerUserId ? ownerUsername : undefined }]
    })
    const reasons = { danger: t('sync.notEnforced'), warning: t('sync.unconfirmed') }
    const syncedIds = reportBulkResults(
      failureText,
      targets,
      results.map(result => confirmedEnforcement(result, reasons)),
      { successTitle: t('sync.selectedSynced'), failureTitle: t('sync.partialTitle') }
    )
    const failedUpdates = updated.filter(application => !syncedIds.has(application.id))
    if (failedUpdates.some(application => !matchesAccess(application, accessFilter))) setFilters({ access: 'all' })
    if (
      runtimeFilter !== 'all' &&
      failedUpdates.some(application => application.status.currentStatus !== runtimeFilter)
    ) {
      setFilters({ runtime: 'all' })
    }
    if (
      enforcementFilter !== 'all' &&
      failedUpdates.some(application => firewallPolicyEnforcement(application).id !== enforcementFilter)
    ) {
      setFilters({ enforcement: 'all' })
    }
    if (filterFirewallApplications(failedUpdates, search.applied).length !== failedUpdates.length) clearSearch()
    setApplications(current => mergeFirewallApplications(current, updated))
    setSelectedIds(new Set(targets.flatMap(({ id }) => (syncedIds.has(id) ? [] : [id]))))
    if (needsRefreshAfterBulk(results)) refreshPage()
  }

  const syncRules = async (sync: () => Promise<void>) => {
    if (refreshing) return
    await run(sync)
  }

  return (
    <DataGridWorkspace
      sectionTitle={t('grid.sectionTitle')}
      search={{
        ...search,
        scope: 'policies',
        placeholder: t('grid.search')
      }}
      filter={{
        content: (
          <>
            <DataGridFilterSelect
              label={t('grid.accessFilter')}
              value={accessFilter}
              onChange={access => setFilters({ access })}
              allLabel={t('grid.anyAccess')}
              options={accessModes.map(value => ({ value, label: t(`access.${value}`) }))}
            />
            <DataGridFilterSelect
              label={t('grid.runtimeFilter')}
              value={runtimeFilter}
              onChange={runtime => setFilters({ runtime })}
              allLabel={t('grid.anyRuntime')}
              options={dataGridFilterValueOptions(
                new Set(applications.map(application => application.status.currentStatus))
              )}
            />
            <DataGridFilterSelect
              label={t('grid.enforcementFilter')}
              value={enforcementFilter}
              onChange={enforcement => setFilters({ enforcement })}
              allLabel={t('grid.anyEnforcement')}
              options={enforcementOptions}
            />
          </>
        ),
        active: dataGridFilterChips([
          {
            id: 'access',
            label: t('grid.accessChip'),
            value: accessFilter,
            valueLabel: isAccessMode(accessFilter) ? t(`access.${accessFilter}`) : undefined,
            onClear: () => setFilters({ access: 'all' })
          },
          {
            id: 'runtime',
            label: t('grid.runtimeChip'),
            value: runtimeFilter,
            onClear: () => setFilters({ runtime: 'all' })
          },
          {
            id: 'enforcement',
            label: t('grid.enforcementChip'),
            value: enforcementFilter,
            valueLabel: enforcementFilter === 'all' ? undefined : outboundEnforcementLabel(enforcementFilter),
            onClear: () => setFilters({ enforcement: 'all' })
          }
        ]),
        onReset: resetFilters
      }}
      selection={{
        count: selectedApplications.length,
        bulkActions: [
          {
            id: 'sync',
            icon: IconShieldCheck,
            label: syncLabel,
            menuLabel: syncLabel,
            disabled: busy,
            pending: reconciling,
            pendingLabel: t('sync.pending'),
            onSelect: () => void syncRules(() => syncSelected(selectedApplications))
          }
        ]
      }}
      disabled={busy}
      actions={
        <MutationButton
          type='button'
          variant='secondary'
          disabled={loading || syncDisabled}
          pending={reconciling}
          pendingLabel={t('sync.pending')}
          onClick={() => void syncRules(syncAll)}
        >
          <IconShieldCheck className='size-4' />
          {t('sync.all')}
        </MutationButton>
      }
    >
      <DataGrid
        fillPage
        columns={columns}
        loading={loading ? { rowCount: 4, selectable: true } : false}
        data={rows}
        virtualized={{
          label: t('grid.rowsLabel'),
          resetKey: JSON.stringify([search.applied, accessFilter, runtimeFilter, enforcementFilter])
        }}
        getRowId={application => application.id}
        sorting={firstOrder}
        selection={{
          disabled: busy,
          selectAllLimit: 100,
          selectedIds,
          onSelectedIdsChange: setSelectedIds
        }}
        minWidth='64rem'
        rowContextMenu={({ original: application }) => (
          <>
            <ContextMenuItem asChild>
              <Link href={appResourceHref(application.id, 'network')}>
                <IconPencil className='size-4' />
                {t('sync.edit')}
              </Link>
            </ContextMenuItem>
            <ContextMenuItem
              disabled={busy}
              onSelect={() => void syncRules(() => syncSelected([application]))}
            >
              <IconShieldCheck className='size-4' />
              {t('sync.one')}
            </ContextMenuItem>
          </>
        )}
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

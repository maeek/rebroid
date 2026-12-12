'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { IconShieldCheck } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
import {
  applyNetworkPolicyAction,
  reconcileNetworkPoliciesAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import {
  approvedDestinationsLabel,
  internetOnlyLabel,
  outboundAccessMode,
  unrestrictedAccessLabel,
  type OutboundAccessMode
} from '@/shared/model/network/outbound-policy'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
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
import { firewallPolicyColumns } from '../ui/firewall-policy-columns'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type { SortingState } from '@tanstack/react-table'

const accessFilterLabels: Record<OutboundAccessMode, string> = {
  approved: approvedDestinationsLabel,
  internet: internetOnlyLabel,
  unrestricted: unrestrictedAccessLabel
}

const matchesAccess = (application: FirewallPolicyApplication, filter: string) =>
  filter === 'all' || outboundAccessMode(application.network.policy) === filter

export const FirewallSettings = ({
  initialApplications,
  loading = false
}: {
  initialApplications: FirewallPolicyApplication[]
  loading?: boolean
}) => {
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
          title: 'Firewall rules synced',
          description: 'The firewall refreshed rules from saved policies and removed stale rules.',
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
              title: 'Some firewall rules could not be confirmed',
              description: `${syncedCount} synced. ${failedIds.size} remain selected for retry.`,
              variant: 'danger'
            }
          : { title: 'Selected firewall rules synced', variant: 'success' }
      )
    } catch (error) {
      toast({
        title: 'Could not sync firewall rules',
        ...failureToastFields(error, 'Check the firewall service and try again.'),
        variant: 'danger'
      })
    } finally {
      mutationPending.current = false
      setReconciling(false)
    }
  }

  return (
    <DataGridWorkspace
      sectionTitle='Network policies'
      search={{
        value: search,
        applied: submittedSearch,
        placeholder: 'Search policies',
        items: searchItems,
        onChange: setSearch,
        onSubmit: value => setSubmittedSearch(value.trim())
      }}
      filter={{
        content: (
          <>
            <FormField
              label='Outbound access'
              layout='vertical'
            >
              <Select
                value={accessFilter}
                onValueChange={setAccessFilter}
              >
                <SelectTrigger className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>Any access mode</SelectItem>
                  {Object.entries(accessFilterLabels).map(([value, label]) => (
                    <SelectItem
                      key={value}
                      value={value}
                    >
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label='Runtime'
              layout='vertical'
            >
              <Select
                value={runtimeFilter}
                onValueChange={setRuntimeFilter}
              >
                <SelectTrigger className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>Any runtime state</SelectItem>
                  {Array.from(new Set(applications.map(application => application.status.currentStatus))).map(value => (
                    <SelectItem
                      key={value}
                      value={value}
                    >
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label='Firewall enforcement'
              layout='vertical'
            >
              <Select
                value={enforcementFilter}
                onValueChange={setEnforcementFilter}
              >
                <SelectTrigger className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='all'>Any enforcement state</SelectItem>
                  {Array.from(
                    new Set(applications.map(application => firewallPolicyEnforcement(application).label))
                  ).map(value => (
                    <SelectItem
                      key={value}
                      value={value}
                    >
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </>
        ),
        active: [
          ...(accessFilter !== 'all'
            ? [
                {
                  id: 'access',
                  label: 'Access',
                  value: accessFilterLabels[accessFilter as OutboundAccessMode],
                  onRemove: () => setAccessFilter('all')
                }
              ]
            : []),
          ...(runtimeFilter !== 'all'
            ? [{ id: 'runtime', label: 'Runtime', value: runtimeFilter, onRemove: () => setRuntimeFilter('all') }]
            : []),
          ...(enforcementFilter !== 'all'
            ? [
                {
                  id: 'enforcement',
                  label: 'Enforcement',
                  value: enforcementFilter,
                  onRemove: () => setEnforcementFilter('all')
                }
              ]
            : [])
        ],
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
          pendingLabel='Syncing…'
          onClick={() => void syncRules(selectedApplications.length ? selectedApplications : 'all')}
        >
          <IconShieldCheck className='size-4' />
          {selectedApplications.length ? `Sync ${selectedApplications.length} selected` : 'Sync all rules'}
        </MutationButton>
      }
    >
      <DataGrid
        fillPage
        columns={firewallPolicyColumns}
        loading={loading ? { rowCount: 4, selectable: true, rowMenu: false } : false}
        data={sortedApplications}
        virtualized={{
          label: 'Firewall applications',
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
            title='No app policies'
            description='Network policies will appear here when application containers are configured.'
          />
        }
      />
    </DataGridWorkspace>
  )
}

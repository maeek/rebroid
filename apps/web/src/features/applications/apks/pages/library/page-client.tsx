'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { apkSearchArtwork } from '@/shared/contracts/workspace-search'
import { isApplicationId } from '@/shared/model/application-id'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAddressFilters, useAddressText } from '@/shared/ui/data-grid/use-address-filters'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ApkListEmptyState } from '../apk-list-empty-state'
import { useApkUploadControls } from '../catalog/apk-upload-controls'
import { RegistryApksFrame } from '../registry/registry-apks-frame'
import { useInspectedApk } from '../registry/use-inspected-apk'
import {
  availableBlockScopes,
  entryActions,
  entryLabel,
  filterLibraryEntries,
  getActionExclusion,
  statusFilters,
  usageFilters
} from './model/library-grid'
import { useExclusionText } from './model/use-exclusion-text'
import { ApkLibraryActionDialog, type PendingLibraryAction } from './ui/library-action-dialog'
import { ApkLibraryBulkActions } from './ui/library-bulk-actions'
import { useApkLibraryColumns } from './ui/library-columns'
import { ApkLibraryDetails } from './ui/library-details'
import { ApkLibraryFilter } from './ui/library-filter'
import { ApkLibraryInspector } from './ui/library-inspector'
import { ApkLibraryRowMenu } from './ui/library-row-menu'
import type {
  ApkBlockScope,
  ApkLibraryAction,
  ApkLibraryData,
  ApkLibraryEntry,
  ApkLibraryMutationResult
} from '@/shared/contracts/apk-library'

const api = '/api/bff/apk-library'
const maxSelectedApks = 100
/** How many skipped APKs a toast names. */
const shownSkips = 3
const getRowId = (row: ApkLibraryEntry) => row.id
const filterChoices = { status: statusFilters, usage: usageFilters }

export const ApkLibraryPageClient = ({
  initialData,
  canUpload = false,
  canPublish = false,
  loading = false
}: {
  initialData: ApkLibraryData
  canUpload?: boolean
  canPublish?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('applications.apks.library')
  const tFilter = useTranslations('applications.apks.filter')
  const failureText = useFailureText()
  const formatters = useFormatters()
  const exclusionText = useExclusionText()
  const columns = useApkLibraryColumns()
  const statusOptions = {
    all: tFilter('status.all'),
    ready: tFilter('status.ready'),
    blocked: tFilter('status.blocked')
  }
  const usageOptions = { all: tFilter('usage.all'), unused: tFilter('usage.unused'), used: tFilter('usage.used') }
  const params = useSearchParams()
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  const { status, usage } = filters
  const { search } = useAddressText()
  const query = search.applied.trim()
  const linkedAppId = params.get('app')
  const hasLinkedApp = isApplicationId(linkedAppId)
  const [data, setData] = useState(initialData)
  const linkedEntry = hasLinkedApp
    ? data.entries.find(entry => entry.apps.some(app => app.id === linkedAppId))
    : undefined
  const { inspectedId, panel, open: openEntry, close: closeEntry } = useInspectedApk(linkedEntry?.id)
  const [action, setAction] = useState<PendingLibraryAction | null>(null)
  const [scope, setScope] = useState<ApkBlockScope>('sha256')
  const [reason, setReason] = useState('')
  const { run, pending: working, failure: actionFailure, clearFailure } = useAction()
  const [readError, setReadError] = useState<string>()
  const filtered = filterLibraryEntries(data.entries, query, status, usage)
  const { selectedIds, selected, setSelectedIds, deselect, clearSelection } = useRowSelection(filtered)
  const canManage = data.canBlock || data.canDelete
  // Where the details are not beside the list, they cover it.
  const coveringEntry = panel ? undefined : data.entries.find(entry => entry.id === inspectedId)

  const { refreshing, refresh } = useRefreshAction(async () => {
    try {
      const next = await getBff<ApkLibraryData>(api)
      setData(next)
      setReadError(undefined)
    } catch (error) {
      setReadError(failureText.message(error, t('refreshFailed')))
    }
  })

  const upload = useApkUploadControls({
    canUpload,
    canPublish,
    disabled: loading || working || refreshing || Boolean(coveringEntry),
    refresh
  })
  const busy = loading || working || refreshing || upload.pending

  const inspectEntry = (entry: ApkLibraryEntry) => openEntry(entry.id)

  const openAction = (next: ApkLibraryAction, entries: ApkLibraryEntry[]) => {
    if (busy || readError || !entries.length) return
    clearFailure()
    setReason('')
    setScope(next === 'delete' ? 'sha256' : (availableBlockScopes(entries, next)[0] ?? 'sha256'))
    setAction({ action: next, entries })
  }

  const runAction = async () => {
    if (!action) return
    const eligible = action.entries.filter(entry => !getActionExclusion(entry, action.action, scope))
    if (!eligible.length) return
    await run(
      async () => {
        const updated = await sendBff<ApkLibraryMutationResult>(api, {
          action: action.action,
          ids: eligible.map(entry => entry.id),
          scope: action.action === 'delete' ? undefined : scope,
          reason: action.action === 'block' ? reason.trim() : undefined
        })
        const changedIds = new Set(updated.changed)
        deselect(changedIds)
        const details = [
          ...action.entries.flatMap(entry => {
            const exclusion = getActionExclusion(entry, action.action, scope)
            return exclusion ? [t('skippedEntry', { name: entryLabel(entry), reason: exclusionText(exclusion) })] : []
          }),
          ...updated.skipped.map(item => {
            const entry = action.entries.find(candidate => candidate.id === item.id)
            return t('skippedEntry', { name: entry ? entryLabel(entry) : t('unknownApk'), reason: item.reason })
          })
        ]
        const byPackage = action.action !== 'delete' && scope === 'package'
        const count = byPackage
          ? new Set(eligible.filter(entry => changedIds.has(entry.id)).map(entry => entry.packageName)).size
          : updated.changed.length
        const target = byPackage ? 'package' : 'apk'
        const message = {
          block: t('result.blocked', { count, target }),
          unblock: t('result.unblocked', { count, target }),
          delete: t('result.deleted', { count, size: formatters.bytes(updated.bytesFreed) })
        }[action.action]
        await refresh()
        setAction(null)
        if (details.length === 0) toast({ title: message, variant: 'success' })
        else {
          const more = details.length - shownSkips
          toast({
            title: [message, t('result.skipped', { count: details.length })].join(' · '),
            description: [
              ...details.slice(0, shownSkips),
              ...(more > 0 ? [t('result.andMore', { count: more })] : [])
            ].join('\n'),
            variant: 'warning'
          })
        }
        if (action.action === 'delete' && inspectedId && changedIds.has(inspectedId)) closeEntry()
      },
      { fallback: t('actionFailed') }
    )
  }

  const abilities = {
    canBlock: data.canBlock && !readError,
    canDelete: data.canDelete && !readError
  }

  return (
    <RegistryApksFrame actions={upload.button}>
      <DataGridWorkspace
        search={{
          ...search,
          scope: 'apkReview',
          placeholder: t('search'),
          items: term =>
            filterLibraryEntries(data.entries, term, status, usage).map(entry => ({
              key: entry.id,
              title: entryLabel(entry),
              artwork: apkSearchArtwork(entry.id),
              detail: entry.packageName ?? entry.originalName,
              keywords: [entry.displayName, entry.originalName, entry.packageName, entry.sha256].join(' '),
              open: () => inspectEntry(entry)
            }))
        }}
        filter={{
          content: (
            <>
              <ApkLibraryFilter
                label={tFilter('status.label')}
                value={status}
                options={statusOptions}
                onChange={value => setFilters({ status: value })}
              />
              <ApkLibraryFilter
                label={tFilter('usage.label')}
                value={usage}
                options={usageOptions}
                onChange={value => setFilters({ usage: value })}
              />
            </>
          ),
          title: t('filterTitle'),
          active: [
            ...(status === 'all'
              ? []
              : [
                  {
                    id: 'status',
                    label: tFilter('status.label'),
                    value: statusOptions[status],
                    onRemove: () => setFilters({ status: 'all' })
                  }
                ]),
            ...(usage === 'all'
              ? []
              : [
                  {
                    id: 'usage',
                    label: tFilter('usage.label'),
                    value: usageOptions[usage],
                    onRemove: () => setFilters({ usage: 'all' })
                  }
                ])
          ],
          onReset: resetFilters
        }}
        selection={{
          count: selected.length,
          stickyMobile: true,
          actions: canManage ? (
            <ApkLibraryBulkActions
              selected={selected}
              {...abilities}
              disabled={busy}
              onAction={next => openAction(next, selected)}
              clear={clearSelection}
            />
          ) : null
        }}
        disabled={busy}
        refresh={
          <PlatformPageRefreshButton
            label={t('refresh')}
            disabled={loading || working}
            isRefreshing={refreshing}
            refreshResult={{ version: data, succeeded: !readError }}
            onRefresh={() => void refresh()}
          />
        }
        notice={
          <>
            {upload.queue}
            {canManage && filtered.length > maxSelectedApks ? (
              <p className='text-sm text-foreground-muted'>{t('selectionLimit', { max: maxSelectedApks })}</p>
            ) : null}
            {readError && filtered.length > 0 ? (
              <Notice
                tone='warning'
                title={readError}
              />
            ) : null}
          </>
        }
      >
        <DataGrid
          loading={loading ? { selectable: true } : false}
          columns={columns}
          data={filtered}
          virtualized={{ fillPage: true, label: t('title'), resetKey: JSON.stringify([query, status, usage]) }}
          getRowId={getRowId}
          selection={
            canManage
              ? { selectedIds, onSelectedIdsChange: setSelectedIds, disabled: busy, maxSelected: maxSelectedApks }
              : undefined
          }
          rowActivation={{
            getLabel: entry => t('review', { name: entryLabel(entry) }),
            onActivate: inspectEntry
          }}
          rowDetails={{
            state: panel,
            getLabel: entryLabel,
            menu: entry =>
              entryActions(entry, abilities).any ? (
                <ApkLibraryRowMenu
                  entry={entry}
                  selected={[]}
                  {...abilities}
                  disabled={busy}
                  onAction={openAction}
                />
              ) : null,
            render: entry => (
              <ApkLibraryDetails
                entry={entry}
                besideList
              />
            )
          }}
          rowContextMenu={({ original: entry }) => (
            <ApkLibraryRowMenu
              entry={entry}
              selected={selectedIds.has(entry.id) ? selected : []}
              {...abilities}
              disabled={busy}
              onInspect={inspectEntry}
              onAction={openAction}
            />
          )}
          emptyState={
            <ApkListEmptyState
              readError={readError}
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          }
        />
      </DataGridWorkspace>
      <ApkLibraryInspector
        entry={action ? null : (coveringEntry ?? null)}
        close={closeEntry}
        {...abilities}
        disabled={busy}
        onAction={openAction}
      />
      {upload.layers}
      <ApkLibraryActionDialog
        pendingAction={action}
        entries={data.entries}
        scope={scope}
        reason={reason}
        pending={working}
        error={actionFailure?.message}
        setScope={setScope}
        setReason={setReason}
        close={() => setAction(null)}
        confirm={() => void runAction()}
      />
    </RegistryApksFrame>
  )
}

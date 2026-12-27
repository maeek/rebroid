'use client'

import { useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { getBff, sendBff } from '@/lib/http/bff'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { useFormatters } from '@/lib/use-formatters'
import { apkSearchArtwork } from '@/shared/contracts/workspace-search'
import { isApplicationId } from '@/shared/model/application-id'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ApkListEmptyState } from '../apk-list-empty-state'
import { useApkUploadControls } from '../catalog/apk-upload-controls'
import { useInspectedApk } from '../registry/use-inspected-apk'
import {
  availableBlockScopes,
  entryLabel,
  filterLibraryEntries,
  getActionExclusion,
  readLibraryFilter,
  statusFilters,
  usageFilters
} from './model/library-grid'
import { useExclusionText } from './model/use-exclusion-text'
import { ApkLibraryActionDialog, type PendingLibraryAction } from './ui/library-action-dialog'
import { ApkLibraryBulkActions } from './ui/library-bulk-actions'
import { useApkLibraryColumns } from './ui/library-columns'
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
const getRowId = (row: ApkLibraryEntry) => row.id
const replaceLibraryQuery = (params: URLSearchParams) => {
  const encoded = params.toString()
  if (encoded === window.location.search.slice(1)) return false
  window.history.replaceState(null, '', encoded ? `?${encoded}` : window.location.pathname)
  return true
}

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
  const query = params.get('q') ?? ''
  const status = readLibraryFilter(params.get('status'), statusFilters, 'all')
  const usage = readLibraryFilter(params.get('usage'), usageFilters, 'all')
  const linkedAppId = params.get('app')
  const hasLinkedApp = isApplicationId(linkedAppId)
  const { inspectedId, inspect } = useInspectedApk()
  const [data, setData] = useState(initialData)
  const [search, setSearch] = useState(query)
  const [action, setAction] = useState<PendingLibraryAction | null>(null)
  const [scope, setScope] = useState<ApkBlockScope>('sha256')
  const [reason, setReason] = useState('')
  const [working, setWorking] = useState(false)
  const [readError, setReadError] = useState<string>()
  const [actionError, setActionError] = useState<string>()
  const [result, setResult] = useState<{ message: string; details: string[] }>()
  const mutationLock = useRef(false)
  const filtered = filterLibraryEntries(data.entries, query, status, usage)
  const { selectedIds, setSelectedIds, deselect, clearSelection } = useRowSelection(filtered)
  const selected = filtered.filter(entry => selectedIds.has(entry.id))
  const canManage = data.canBlock || data.canDelete
  const inspectedEntry = data.entries.find(entry => {
    if (inspectedId) return entry.id === inspectedId
    return hasLinkedApp && entry.apps.some(app => app.id === linkedAppId)
  })

  const updateFilters = (changes: Record<string, string>) => {
    const updated = new URLSearchParams(window.location.search)
    for (const [key, value] of Object.entries(changes)) {
      if (value && (key === 'q' || value !== 'all')) updated.set(key, value)
      else updated.delete(key)
    }
    if (!replaceLibraryQuery(updated)) return
    clearSelection()
  }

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
    disabled: loading || working || refreshing || Boolean(inspectedEntry),
    refresh
  })
  const busy = loading || working || refreshing || upload.pending

  const closeInspector = () => {
    const updated = new URLSearchParams(window.location.search)
    updated.delete('app')
    afterClosingBackEntry(() => inspect(null, updated))
  }

  const inspectEntry = (entry: ApkLibraryEntry) => {
    const updated = new URLSearchParams(window.location.search)
    updated.delete('app')
    inspect(entry.id, updated)
  }

  const openAction = (next: ApkLibraryAction, entries: ApkLibraryEntry[]) => {
    if (busy || readError || !entries.length) return
    setActionError(undefined)
    setResult(undefined)
    setReason('')
    setScope(next === 'delete' ? 'sha256' : (availableBlockScopes(entries, next)[0] ?? 'sha256'))
    setAction({ action: next, entries })
  }

  const runAction = async () => {
    if (!action || mutationLock.current) return
    const eligible = action.entries.filter(entry => !getActionExclusion(entry, action.action, scope))
    if (!eligible.length) return
    mutationLock.current = true
    setWorking(true)
    setActionError(undefined)
    try {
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
      setResult({
        message: details.length ? t('result.withSkipped', { message, count: details.length }) : message,
        details
      })
      await refresh()
      setAction(null)
      if (action.action === 'delete' && inspectedId && changedIds.has(inspectedId)) closeInspector()
    } catch (error) {
      setActionError(failureText.message(error, t('actionFailed')))
    } finally {
      mutationLock.current = false
      setWorking(false)
    }
  }

  return (
    <>
      <DataGridWorkspace
        actions={upload.button}
        search={{
          value: search,
          applied: query,
          scope: 'apkReview',
          placeholder: t('search'),
          items: text =>
            filterLibraryEntries(data.entries, text, status, usage).map(entry => ({
              key: entry.id,
              title: entryLabel(entry),
              artwork: apkSearchArtwork(entry.id),
              detail: entry.packageName ?? entry.originalName,
              keywords: [entry.displayName, entry.originalName, entry.packageName, entry.sha256].join(' '),
              open: () => inspectEntry(entry)
            })),
          onChange: setSearch,
          onSubmit: value => updateFilters({ q: value.trim() })
        }}
        filter={{
          content: (
            <>
              <ApkLibraryFilter
                label={tFilter('status.label')}
                value={status}
                options={statusOptions}
                onChange={value => updateFilters({ status: value })}
              />
              <ApkLibraryFilter
                label={tFilter('usage.label')}
                value={usage}
                options={usageOptions}
                onChange={value => updateFilters({ usage: value })}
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
                    onRemove: () => updateFilters({ status: 'all' })
                  }
                ]),
            ...(usage === 'all'
              ? []
              : [
                  {
                    id: 'usage',
                    label: tFilter('usage.label'),
                    value: usageOptions[usage],
                    onRemove: () => updateFilters({ usage: 'all' })
                  }
                ])
          ],
          onReset: () => updateFilters({ status: 'all', usage: 'all' })
        }}
        selection={{
          count: selected.length,
          stickyMobile: true,
          actions: canManage ? (
            <ApkLibraryBulkActions
              selected={selected}
              canBlock={data.canBlock && !readError}
              canDelete={data.canDelete && !readError}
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
            {result ? (
              <Notice
                tone={result.details.length ? 'warning' : 'success'}
                title={result.message}
              >
                {result.details.length ? (
                  <ul className='list-disc pl-4 [overflow-wrap:anywhere]'>
                    {result.details.map((detail, index) => (
                      <li key={`${index}:${detail}`}>{detail}</li>
                    ))}
                  </ul>
                ) : null}
              </Notice>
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
          rowContextMenu={({ original: entry }) => (
            <ApkLibraryRowMenu
              entry={entry}
              selected={selectedIds.has(entry.id) ? selected : []}
              canBlock={data.canBlock && !readError}
              canDelete={data.canDelete && !readError}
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
        entry={action ? null : (inspectedEntry ?? null)}
        close={closeInspector}
        canBlock={data.canBlock && !busy && !readError}
        canDelete={data.canDelete && !busy && !readError}
        onAction={openAction}
      />
      {upload.layers}
      <ApkLibraryActionDialog
        pendingAction={action}
        entries={data.entries}
        scope={scope}
        reason={reason}
        pending={working}
        error={actionError}
        setScope={setScope}
        setReason={setReason}
        close={() => setAction(null)}
        confirm={() => void runAction()}
      />
    </>
  )
}

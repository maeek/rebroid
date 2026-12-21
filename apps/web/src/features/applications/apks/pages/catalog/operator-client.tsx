'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { getBff } from '@/lib/http/bff'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { useFormatters } from '@/lib/use-formatters'
import { apkSearchArtwork } from '@/shared/contracts/workspace-search'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ApkListEmptyState } from '../apk-list-empty-state'
import { ApkLibraryFilter } from '../library/ui/library-filter'
import { useApkUploadControls } from './apk-upload-controls'
import { useCatalogColumns } from './operator-columns'
import type { ApkChoice } from '@/shared/contracts/apk-library'

type Scope = 'all' | 'account' | 'shared'
const getRowId = (row: ApkChoice) => row.id
const inspect = (apk: string | null) => {
  const url = new URL(window.location.href)
  if (apk) url.searchParams.set('apk', apk)
  else url.searchParams.delete('apk')
  window.history.replaceState(null, '', url.pathname + url.search)
}

export function OperatorApksClient({
  entries,
  canCreate = false,
  canUpload = false,
  canPublish = false,
  loading = false
}: {
  entries: ApkChoice[]
  canCreate?: boolean
  canUpload?: boolean
  canPublish?: boolean
  loading?: boolean
}) {
  const t = useTranslations('applications.apks.catalog')
  const tAudience = useTranslations('applications.apks.audience')
  const tRegistry = useTranslations('applications.apks.registry')
  const failureText = useFailureText()
  const formatters = useFormatters()
  const columns = useCatalogColumns()
  const scopes: Record<Scope, string> = {
    all: t('allApks'),
    account: tAudience('account'),
    shared: tAudience('shared')
  }
  const [rows, setRows] = useState(entries)
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [error, setError] = useState<string>()
  const selectedId = useSearchParams().get('apk')
  const selected = rows.find(row => row.id === selectedId)
  const { payload, onOpenChangeComplete } = useDialogPayload(selected ?? null)
  const details = payload ?? selected
  const { refreshing, refresh } = useRefreshAction(async () => {
    try {
      setRows(await getBff<ApkChoice[]>('/api/bff/apks'))
      setError(undefined)
    } catch (cause) {
      setError(failureText.message(cause, t('refreshFailed')))
    }
  })
  const upload = useApkUploadControls({
    canUpload,
    canPublish,
    disabled: loading || refreshing || Boolean(selected),
    refresh
  })
  const mayUpload = upload.mayUpload
  const matchingApks = (text: string) => {
    const query = text.trim().toLowerCase()
    return rows.filter(
      row =>
        (scope === 'all' || row.isShared === (scope === 'shared')) &&
        [row.originalName, row.displayName, row.packageName, row.sha256].some(v => v?.toLowerCase().includes(query))
    )
  }
  const filtered = matchingApks(search)
  let emptyDescription = t('empty.description')
  if (rows.length) emptyDescription = t('empty.noMatchesDescription')
  else if (mayUpload) emptyDescription = t('empty.uploadDescription')
  const searchApks = (text: string) => {
    const query = text.trim().toLowerCase()
    return matchingApks(query).map(row => {
      const href = `/registry?${new URLSearchParams({ apk: row.id })}`
      const fields = [row.originalName, row.displayName, row.packageName, row.sha256]
      const title = row.displayName ?? row.originalName
      const match = fields.find(value => value && value !== title && value.toLowerCase().includes(query))
      return {
        key: href,
        artwork: apkSearchArtwork(row.id),
        href,
        title,
        detail: (query && match) || row.packageName || row.originalName,
        keywords: fields.join(' ')
      }
    })
  }
  return (
    <>
      <DataGridWorkspace
        sectionTitle={tRegistry('sections.apks')}
        actions={upload.button}
        search={{
          value: search,
          items: searchApks,
          scope: 'apkLibrary',
          placeholder: t('search'),
          onChange: setSearch,
          onSubmit: setSearch
        }}
        filter={{
          content: (
            <ApkLibraryFilter
              label={t('availability')}
              value={scope}
              options={scopes}
              onChange={setScope}
            />
          ),
          active:
            scope === 'all'
              ? []
              : [{ id: 'scope', label: t('availability'), value: scopes[scope], onRemove: () => setScope('all') }],
          onReset: () => setScope('all')
        }}
        disabled={loading}
        refresh={
          <PlatformPageRefreshButton
            label={t('refresh')}
            disabled={loading || upload.pending}
            isRefreshing={refreshing}
            refreshResult={{ version: rows, succeeded: !error }}
            onRefresh={() => void refresh()}
          />
        }
        notice={
          <>
            {upload.queue}
            {error && rows.length > 0 && (
              <Notice
                tone='warning'
                title={t('staleTitle')}
                description={t('staleDescription')}
                details={error}
              />
            )}
            {selectedId && !selected && !loading && !error && (
              <Notice
                tone='warning'
                title={t('unavailable')}
              />
            )}
          </>
        }
      >
        <DataGrid
          columns={columns}
          data={filtered}
          getRowId={getRowId}
          loading={loading}
          virtualized={{ label: t('title'), resetKey: JSON.stringify([scope, search]) }}
          rowActivation={{ getLabel: row => t('view', { name: row.originalName }), onActivate: row => inspect(row.id) }}
          emptyState={
            <ApkListEmptyState
              readError={rows.length ? undefined : error}
              retry={{ label: t('retry'), retry: true, pending: refreshing, onClick: () => void refresh() }}
              title={rows.length ? t('empty.noMatchesTitle') : t('empty.title')}
              description={emptyDescription}
            />
          }
        />
      </DataGridWorkspace>
      <Sheet
        open={Boolean(selected)}
        onOpenChange={open => {
          if (!open) afterClosingBackEntry(() => inspect(null))
        }}
        onOpenChangeComplete={onOpenChangeComplete}
      >
        <SheetContent className='flex h-dvh w-full flex-col gap-5 overflow-y-auto sm:max-w-lg'>
          {details && (
            <>
              <SheetHeader>
                <SheetTitle
                  className='break-words pr-8'
                  translate='no'
                >
                  {details.displayName ?? details.originalName}
                </SheetTitle>
                <SheetDescription>
                  {details.isShared ? t('details.sharedDescription') : t('details.privateDescription')}
                </SheetDescription>
              </SheetHeader>
              <DetailFields
                title={t('details.title')}
                fields={[
                  { label: t('details.filename'), value: details.originalName, fullWidth: true },
                  { label: t('details.package'), value: details.packageName, code: true, fullWidth: true },
                  { label: t('details.size'), value: formatters.bytes(details.sizeBytes) },
                  { label: 'SHA-256', value: details.sha256, copyValue: details.sha256, code: true, fullWidth: true }
                ]}
              />
              {canCreate && (
                <Button
                  asChild
                  className='self-start'
                >
                  <Link href={`/machines/new/android?${new URLSearchParams({ kind: 'managed', apk: details.id })}`}>
                    {t('createWithApk')}
                  </Link>
                </Button>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>
      {upload.layers}
    </>
  )
}

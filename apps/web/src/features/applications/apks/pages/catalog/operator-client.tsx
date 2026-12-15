'use client'

import { useRef, useState } from 'react'
import { IconUpload } from '@tabler/icons-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { formatBytes } from '@/lib/format-bytes'
import { getBff } from '@/lib/http/bff'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { apkSearchArtwork } from '@/shared/contracts/workspace-search'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { StandardPage, PageContent } from '@/shared/ui/page/page-layout'
import { ApkListEmptyState } from '../apk-list-empty-state'
import { ApkLibraryFilter } from '../library/ui/library-filter'
import { apkAudienceLabels } from './catalog-audience'
import { ApkLibraryDropOverlay } from './catalog-drop-overlay'
import { ApkUploadDialog, type UploadDraft } from './catalog-upload-dialog'
import { ApkLibraryUploadQueue, useLibraryUploads } from './catalog-upload-queue'
import { catalogColumns } from './operator-columns'
import type { ApkChoice } from '@/shared/contracts/apk-library'

const scopes = { all: 'All APKs', ...apkAudienceLabels } as const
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
  const failureText = useFailureText()
  const [rows, setRows] = useState(entries)
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState<keyof typeof scopes>('all')
  const [draft, setDraft] = useState<UploadDraft | null>(null)
  const uploadTrigger = useRef<HTMLButtonElement>(null)
  const mayUpload = canUpload || canPublish
  const startUpload = (files: File[]) => setDraft({ files, audience: canUpload ? 'account' : 'shared' })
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
      setError(failureText.message(cause, 'Could not refresh the APK library.'))
    }
  })
  const uploads = useLibraryUploads(refresh)
  const busy = loading || refreshing || uploads.pending
  const matchingApks = (text: string) => {
    const query = text.trim().toLowerCase()
    return rows.filter(
      row =>
        (scope === 'all' || row.isShared === (scope === 'shared')) &&
        [row.originalName, row.displayName, row.packageName, row.sha256].some(v => v?.toLowerCase().includes(query))
    )
  }
  const filtered = matchingApks(search)
  let emptyDescription = 'Your saved packages and APKs shared by an administrator appear here.'
  if (rows.length) emptyDescription = 'Try another search or availability filter.'
  else if (mayUpload) emptyDescription = 'Save Android app packages here to use on your devices.'
  const searchApks = (text: string) => {
    const query = text.trim().toLowerCase()
    return matchingApks(query).map(row => {
      const href = `/apks?${new URLSearchParams({ apk: row.id })}`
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
        renderPage={(toolbar, content) => (
          <StandardPage
            gridToolbar
            className='gap-2'
          >
            <PageHeader
              title='APK library'
              breadcrumbTools={toolbar}
              actions={
                <>
                  {mayUpload && (
                    <Button
                      ref={uploadTrigger}
                      disabled={busy}
                      onClick={() => startUpload([])}
                    >
                      <IconUpload aria-hidden />
                      Upload APK
                    </Button>
                  )}
                </>
              }
            />
            <PageContent>
              {mayUpload && (
                <ApkLibraryDropOverlay
                  disabled={busy || Boolean(selected) || Boolean(draft)}
                  onFiles={startUpload}
                />
              )}
              <div className='grid min-w-0 gap-4'>
                <ApkLibraryUploadQueue {...uploads} />
                {content}
              </div>
            </PageContent>
          </StandardPage>
        )}
        search={{
          value: search,
          items: searchApks,
          scopeLabel: 'APK library',
          placeholder: 'Search APKs',
          onChange: setSearch,
          onSubmit: setSearch
        }}
        filter={{
          content: (
            <ApkLibraryFilter
              label='Availability'
              value={scope}
              options={scopes}
              onChange={setScope}
            />
          ),
          active:
            scope === 'all'
              ? []
              : [{ id: 'scope', label: 'Availability', value: scopes[scope], onRemove: () => setScope('all') }],
          onReset: () => setScope('all')
        }}
        disabled={loading}
        refresh={
          <PlatformPageRefreshButton
            label='Refresh APK library'
            disabled={loading || uploads.pending}
            isRefreshing={refreshing}
            refreshResult={{ version: rows, succeeded: !error }}
            onRefresh={() => void refresh()}
          />
        }
        notice={
          <>
            {error && rows.length > 0 && (
              <Notice
                tone='warning'
                title='APK library could not be refreshed'
                description='Showing your last loaded packages.'
                details={error}
              />
            )}
            {selectedId && !selected && !loading && !error && (
              <Notice
                tone='warning'
                title='This APK is unavailable in your library.'
              />
            )}
          </>
        }
      >
        <DataGrid
          columns={catalogColumns}
          data={filtered}
          getRowId={getRowId}
          loading={loading}
          virtualized={{ fillPage: true, label: 'APK library', resetKey: JSON.stringify([scope, search]) }}
          rowActivation={{ getLabel: row => `View ${row.originalName}`, onActivate: row => inspect(row.id) }}
          emptyState={
            <ApkListEmptyState
              readError={rows.length ? undefined : error}
              retry={{ label: 'Retry', pending: refreshing, onClick: () => void refresh() }}
              title={rows.length ? 'No matching APKs' : 'No APKs yet'}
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
                  {details.isShared
                    ? 'Everyone with APK library access can use this file.'
                    : 'Only you can use this file from your library.'}
                </SheetDescription>
              </SheetHeader>
              <DetailFields
                title='File details'
                fields={[
                  { label: 'Filename', value: details.originalName, fullWidth: true },
                  { label: 'Android package', value: details.packageName, code: true, fullWidth: true },
                  { label: 'Size', value: formatBytes(details.sizeBytes) },
                  { label: 'SHA-256', value: details.sha256, copyValue: details.sha256, code: true, fullWidth: true }
                ]}
              />
              {canCreate && (
                <Button
                  asChild
                  className='self-start'
                >
                  <Link href={`/devices/new?${new URLSearchParams({ kind: 'managed', apk: details.id })}`}>
                    {inventoryLabels.fromApk}
                  </Link>
                </Button>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>
      <ApkUploadDialog
        draft={draft}
        setDraft={setDraft}
        canUpload={canUpload}
        canPublish={canPublish}
        finalFocus={uploadTrigger}
        onConfirm={(files, shared) => {
          if (busy || (shared ? !canPublish : !canUpload)) return
          uploads.addFiles(files, shared)
          setDraft(null)
        }}
      />
    </>
  )
}

'use client'

import { useState } from 'react'
import { IconListDetails, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRefreshAction } from '@/hooks/use-refresh-action'
import { getBff } from '@/lib/http/bff'
import { apkSearchArtwork } from '@/shared/contracts/workspace-search'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAddressFilters, useAddressText } from '@/shared/ui/data-grid/use-address-filters'
import { ApkListEmptyState } from '../apk-list-empty-state'
import { ApkLibraryFilter } from '../library/ui/library-filter'
import { ApkDetailsDrawer } from '../registry/apk-details-drawer'
import { RegistryApksFrame } from '../registry/registry-apks-frame'
import { useInspectedApk } from '../registry/use-inspected-apk'
import { useApkUploadControls } from './apk-upload-controls'
import { CatalogApkDetails } from './catalog-details'
import { useCatalogColumns } from './operator-columns'
import type { ApkChoice } from '@/shared/contracts/apk-library'

const filterChoices = { scope: ['account', 'shared'] } as const
type Scope = 'all' | (typeof filterChoices.scope)[number]
const getRowId = (row: ApkChoice) => row.id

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
  const failureText = useFailureText()
  const columns = useCatalogColumns()
  const scopes: Record<Scope, string> = {
    all: t('allApks'),
    account: tAudience('account'),
    shared: tAudience('shared')
  }
  const [rows, setRows] = useState(entries)
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  const { scope } = filters
  const { search } = useAddressText()
  const [error, setError] = useState<string>()
  const { inspectedId: selectedId, panel, open, close } = useInspectedApk()
  const selected = rows.find(row => row.id === selectedId)
  // Where the details are not beside the list, they cover it.
  const covering = panel ? undefined : selected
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
    disabled: loading || refreshing || Boolean(covering),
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
  const filtered = matchingApks(search.applied)
  let emptyDescription = t('empty.description')
  if (rows.length) emptyDescription = t('empty.noMatchesDescription')
  else if (mayUpload) emptyDescription = t('empty.uploadDescription')
  const searchApks = (text: string) => {
    const query = text.trim().toLowerCase()
    return matchingApks(query).map(row => {
      const href = pagePath('/registry/apks/[id]', { id: row.id })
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
    <RegistryApksFrame actions={upload.button}>
      <DataGridWorkspace
        search={{
          ...search,
          items: searchApks,
          scope: 'apkLibrary',
          placeholder: t('search')
        }}
        filter={{
          content: (
            <ApkLibraryFilter
              label={t('availability')}
              value={scope}
              options={scopes}
              onChange={next => setFilters({ scope: next })}
            />
          ),
          active:
            scope === 'all'
              ? []
              : [{ id: 'scope', label: t('availability'), value: scopes[scope], onRemove: resetFilters }],
          onReset: resetFilters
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
          virtualized={{
            fillPage: true,
            label: t('title'),
            resetKey: JSON.stringify([scope, search.applied])
          }}
          rowActivation={{
            getLabel: row => t('view', { name: row.originalName }),
            onActivate: row => open(row.id)
          }}
          rowDetails={{
            state: panel,
            getLabel: row => row.displayName ?? row.originalName,
            // The details have the one action themselves.
            menu: () => null,
            render: row => (
              <CatalogApkDetails
                apk={row}
                canCreate={canCreate}
                besideList
              />
            )
          }}
          rowContextMenu={({ original: apk }) => (
            <>
              <ContextMenuItem onSelect={() => open(apk.id)}>
                <IconListDetails className='size-4' />
                {t('viewDetails')}
              </ContextMenuItem>
              {canCreate ? (
                <ContextMenuItem asChild>
                  <Link href={withQuery(pagePath('/machines/new/android'), { apk: apk.id })}>
                    <IconPlus className='size-4' />
                    {t('createWithApk')}
                  </Link>
                </ContextMenuItem>
              ) : null}
            </>
          )}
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
      <ApkDetailsDrawer
        apk={covering ?? null}
        onClose={close}
        title={row => row.displayName ?? row.originalName}
        summary={row => (row.isShared ? t('details.sharedDescription') : t('details.privateDescription'))}
      >
        {row => (
          <CatalogApkDetails
            apk={row}
            canCreate={canCreate}
          />
        )}
      </ApkDetailsDrawer>
      {upload.layers}
    </RegistryApksFrame>
  )
}

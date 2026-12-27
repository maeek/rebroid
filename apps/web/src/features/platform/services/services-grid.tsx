'use client'

import { useMemo, useState } from 'react'
import { IconArrowRight, IconBox, IconEye, IconFileText } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ServiceConnectionLinks } from '@/shared/ui/platform/service-connection-links'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ServiceRow } from './service-row'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const serviceHealthNote = ({ state }: ServiceRow) =>
  ['healthy', 'disabled'].includes(state.status) ? undefined : state.description

export const ServicesGrid = ({
  rows,
  loadingRowCount,
  disabled = false,
  onActivate
}: {
  rows: ServiceRow[]
  loadingRowCount?: number
  disabled?: boolean
  onActivate: (service: ServiceRow) => void
}) => {
  const t = useTranslations('platformServices.grid')
  const linkText = useTranslations('sharedUi.serviceLinks')
  const formatters = useFormatters()
  const detailsLabel = t('viewDetails')
  const loading = loadingRowCount !== undefined
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const columns = useMemo<DataGridColumnDef<ServiceRow>[]>(
    () => [
      {
        accessorKey: 'title',
        header: t('columns.service'),
        size: 320,
        enableHiding: false,
        meta: {
          label: t('columns.service'),
          compactSlot: 'title',
          skeleton: {
            kind: 'custom',
            render: () => (
              <div className='flex min-w-0 items-center gap-3'>
                <Skeleton className='size-9 shrink-0 rounded-control' />
                <div className={cn('grid min-w-0 flex-1 content-center gap-1', styles.settingsTouchTarget)}>
                  <Skeleton className='h-5 w-36 max-w-full' />
                  <Skeleton className={cn('h-4 w-2/3', styles.settingsWideOnly)} />
                </div>
              </div>
            )
          }
        },
        cell: ({ row: { original: service } }) => (
          <div
            id={service.id}
            className='flex min-w-0 scroll-mt-[calc(var(--console-top-inset)+2rem)] items-center gap-3'
          >
            <div
              aria-hidden='true'
              className='flex size-9 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary'
            >
              {service.icon}
            </div>
            <div className='grid min-w-0 flex-1 gap-1'>
              <ResourceLink
                href={service.href}
                className={cn(
                  'justify-self-start truncate font-medium focus-visible:ring-inset',
                  styles.settingsTouchTarget
                )}
              >
                {service.title}
              </ResourceLink>
              <span className={cn('truncate text-xs text-foreground-muted', styles.settingsWideOnly)}>
                {service.description}
              </span>
            </div>
          </div>
        )
      },
      {
        id: 'state',
        header: t('columns.status'),
        size: 240,
        enableHiding: false,
        meta: { label: t('columns.status'), compactSlot: 'status', skeleton: { kind: 'badge' } },
        cell: ({ row: { original: service } }) => {
          const note = serviceHealthNote(service)
          return (
            <div className='grid justify-items-start gap-1'>
              <DataGridStatus
                tone={service.state.tone}
                title={service.state.description}
              >
                {service.state.label}
              </DataGridStatus>
              {note ? (
                <span className={cn('truncate text-xs text-foreground-muted', styles.settingsWideOnly)}>{note}</span>
              ) : null}
            </div>
          )
        }
      },
      {
        accessorKey: 'endpoint',
        header: t('columns.connection'),
        size: 320,
        meta: {
          label: t('columns.connection'),
          compactSlot: 'details',
          skeleton: {
            kind: 'custom',
            render: () => (
              <div className='grid gap-1'>
                <Skeleton className='h-5 w-[78%]' />
                <Skeleton className='h-4 w-[42%] opacity-70' />
              </div>
            )
          }
        },
        cell: ({ row: { original: service } }) => {
          const note = serviceHealthNote(service)
          return (
            <div className='grid min-w-0 gap-1'>
              <span className={cn('truncate', styles.settingsOnly)}>{note ?? service.description}</span>
              <span className='block truncate text-foreground-muted'>
                <span className={cn('text-xs font-medium', styles.settingsOnly)}>{t('connectionPrefix')}</span>
                {service.endpoint ?? t('notConfigured')}
              </span>
              {service.timeoutMs !== null || service.containerId ? (
                <div className={cn('flex min-w-0 items-center gap-3', styles.settingsWideOnly)}>
                  {service.timeoutMs !== null ? (
                    <span className='text-xs tabular-nums text-foreground-muted'>
                      {t('timeout', { timeout: formatters.number(service.timeoutMs) })}
                    </span>
                  ) : null}
                  <ServiceConnectionLinks
                    containerId={service.containerId}
                    serviceName={service.title}
                  />
                </div>
              ) : null}
            </div>
          )
        }
      },
      {
        id: 'actions',
        header: t('columns.actions'),
        size: 176,
        minSize: 176,
        enableHiding: false,
        enableSorting: false,
        enableResizing: false,
        meta: { label: t('columns.actions'), skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row: { original: service } }) => (
          <ResourceLink
            href={service.href}
            className='inline-flex min-h-8 items-center gap-2 whitespace-nowrap px-1 font-medium focus-visible:ring-inset'
          >
            {detailsLabel}
            <IconArrowRight
              aria-hidden='true'
              className='size-4 shrink-0'
            />
          </ResourceLink>
        )
      }
    ],
    [detailsLabel, formatters, t]
  )
  const { rows: visibleRows, searchItems } = useLocalGridSearch(rows, search, service => ({
    key: service.id,
    title: service.title,
    detail: service.state.label + ' · ' + service.description,
    keywords: `${service.title} ${service.description} ${service.endpoint ?? ''} ${service.state.label} ${service.settingsSummary}`,
    href: service.href
  }))

  return (
    <DataGridWorkspace
      search={{
        value: searchDraft,
        applied: search,
        scope: 'services',
        placeholder: t('searchPlaceholder'),
        items: searchItems,
        onChange: setSearchDraft,
        onSubmit: setSearch
      }}
      disabled={loading}
    >
      <DataGrid
        columns={columns}
        data={visibleRows}
        totalItems={visibleRows.length}
        pageIndex={0}
        pageSize={Math.max(visibleRows.length, 1)}
        getRowId={row => row.id}
        rowActivation={{
          getLabel: row => t('viewDetailsFor', { service: row.title }),
          onActivate: service => {
            if (!disabled) onActivate(service)
          }
        }}
        rowContextMenu={({ original: { href, containerId } }) => (
          <>
            <ContextMenuItem asChild>
              <Link href={href}>
                <IconEye className='size-4' />
                {detailsLabel}
              </Link>
            </ContextMenuItem>
            {containerId ? (
              <>
                <ContextMenuItem asChild>
                  <Link href={containerResourceHref({ hostId: localDockerHostId, id: containerId })}>
                    <IconBox className='size-4' />
                    {linkText('container')}
                  </Link>
                </ContextMenuItem>
                <ContextMenuItem asChild>
                  <Link href={containerResourceHref({ hostId: localDockerHostId, id: containerId }, 'logs')}>
                    <IconFileText className='size-4' />
                    {linkText('logs')}
                  </Link>
                </ContextMenuItem>
              </>
            ) : null}
          </>
        )}
        minWidth='61rem'
        loading={loading ? { rowCount: loadingRowCount } : false}
        emptyState={
          <DataGridEmptyState
            artwork='network'
            artworkSize='page'
            title={t('emptyTitle')}
          />
        }
      />
    </DataGridWorkspace>
  )
}

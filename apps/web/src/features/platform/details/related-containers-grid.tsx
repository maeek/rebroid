'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconEye } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { ContainerStateStatus } from '@/features/platform/components/runtime-containers-table-parts'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { PlatformContainer } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export type RelatedContainerAddress = { ipv4Address: string | null; macAddress: string | null }

export const RelatedContainersGrid = ({
  hostId,
  containers,
  relation,
  addresses,
  loading = false,
  rowMenuItems
}: {
  /** The Docker host of all the containers. */
  hostId: string
  containers: PlatformContainer[]
  relation: 'application' | 'image'
  /** Network endpoint addresses by container ID, shown in their own column. */
  addresses?: Record<string, RelatedContainerAddress>
  loading?: boolean
  /** Extra row menu items after Details. */
  rowMenuItems?: (container: PlatformContainer) => ReactNode
}) => {
  const t = useTranslations('platformDetails.relatedContainers')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const { rows: visibleContainers, searchItems } = useLocalGridSearch(containers, search, container => ({
    key: container.id,
    title: container.names[0] ?? container.shortId,
    detail: [container.image, container.applicationName].filter(Boolean).join(' · '),
    keywords: `${container.names.join(' ')} ${container.id} ${container.image} ${container.applicationId ?? ''} ${container.applicationName ?? ''}`,
    href: containerResourceHref({ hostId, id: container.id })
  }))
  // Containers of another host belong to no device here.
  const showsRelation = relation === 'image' || isLocalDockerHost(hostId)
  const columns = useMemo<DataGridColumnDef<PlatformContainer>[]>(
    () => [
      {
        id: 'name',
        accessorFn: container => container.names[0] ?? container.shortId,
        header: t('columns.container'),
        size: 320,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('columns.container'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className={`grid gap-1 ${styles.settingsStack}`}>
            <ResourceLink
              className='whitespace-normal break-words font-medium'
              href={containerResourceHref({ hostId, id: row.original.id })}
            >
              {row.original.names[0] ?? row.original.shortId}
            </ResourceLink>
            <span className='truncate font-mono text-xs text-foreground-muted'>{row.original.shortId}</span>
          </div>
        )
      },
      {
        id: 'state',
        accessorFn: container => container.state,
        header: t('columns.state'),
        size: 128,
        meta: { compactSlot: 'status', label: t('columns.state'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => <ContainerStateStatus state={row.original.state} />
      },
      ...(showsRelation
        ? [
            {
              id: 'relation',
              accessorFn: container =>
                relation === 'application'
                  ? (container.applicationName ?? container.applicationId ?? t('unmanaged'))
                  : container.image,
              header: relation === 'application' ? t('columns.application') : t('columns.image'),
              size: 320,
              meta: {
                compactSlot: 'details',
                label: relation === 'application' ? t('columns.application') : t('columns.image'),
                skeleton: { kind: relation === 'application' ? 'stacked' : 'text' }
              },
              cell: ({ row }) => {
                const container = row.original
                if (relation === 'application' && container.applicationId) {
                  return (
                    <ApplicationReference
                      id={container.applicationId}
                      name={container.applicationName}
                      href={resourceMachineHref(container.labels, container.applicationId)}
                    />
                  )
                }
                if (relation === 'image' && container.imageId) {
                  return (
                    <ResourceLink
                      href={imageHref({ hostId, id: container.imageId })}
                      className='whitespace-normal break-words'
                    >
                      {container.image}
                    </ResourceLink>
                  )
                }
                return (
                  <span className='text-foreground-muted'>
                    {relation === 'image' ? container.image : t('unmanaged')}
                  </span>
                )
              }
            } satisfies DataGridColumnDef<PlatformContainer>
          ]
        : []),
      ...(addresses
        ? [
            {
              id: 'address',
              accessorFn: (container: PlatformContainer) => addresses[container.id]?.ipv4Address ?? '',
              header: t('columns.address'),
              size: 224,
              meta: { compactSlot: 'details', label: t('columns.address'), skeleton: { kind: 'stacked' } },
              cell: ({ row }) => {
                const address = addresses[row.original.id]
                return (
                  <div className={`grid gap-1 ${styles.settingsStack}`}>
                    <span className='font-mono text-sm'>{address?.ipv4Address ?? t('noAddress')}</span>
                    {address?.macAddress ? (
                      <span className='font-mono text-xs text-foreground-muted'>{address.macAddress}</span>
                    ) : null}
                  </div>
                )
              }
            } satisfies DataGridColumnDef<PlatformContainer>
          ]
        : [])
    ],
    [addresses, hostId, relation, showsRelation, t]
  )

  return (
    <DataGridWorkspace
      search={{
        value: searchDraft,
        applied: search,
        scope: 'relatedContainers',
        placeholder: t('searchPlaceholder'),
        items: searchItems,
        onChange: setSearchDraft,
        onSubmit: setSearch
      }}
      disabled={loading}
    >
      <DataGrid
        loading={loading}
        columns={columns}
        data={visibleContainers}
        virtualized={{ label: t('label'), resetKey: search }}
        getRowId={container => container.id}
        minWidth='48rem'
        emptyState={
          <DataGridEmptyState
            artwork='inventory'
            title={t('emptyTitle')}
            description={t('emptyDescription')}
          />
        }
        rowContextMenu={row => (
          <>
            <ContextMenuItem asChild>
              <Link href={containerResourceHref({ hostId, id: row.original.id })}>
                <IconEye className='size-4' />
                {t('details')}
              </Link>
            </ContextMenuItem>
            {rowMenuItems?.(row.original)}
          </>
        )}
      />
    </DataGridWorkspace>
  )
}

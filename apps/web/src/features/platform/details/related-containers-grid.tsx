'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconEye } from '@tabler/icons-react'
import Link from 'next/link'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { ContainerStateStatus } from '@/features/platform/components/runtime-containers-table-parts'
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
  containers,
  relation,
  addresses,
  loading = false,
  rowMenuItems
}: {
  containers: PlatformContainer[]
  relation: 'application' | 'image'
  /** Network endpoint addresses by container ID, shown in their own column. */
  addresses?: Record<string, RelatedContainerAddress>
  loading?: boolean
  /** Extra row menu items after Details. */
  rowMenuItems?: (container: PlatformContainer) => ReactNode
}) => {
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const { rows: visibleContainers, searchItems } = useLocalGridSearch(containers, search, container => ({
    key: container.id,
    title: container.names[0] ?? container.shortId,
    detail: [container.image, container.applicationName].filter(Boolean).join(' · '),
    keywords: `${container.names.join(' ')} ${container.id} ${container.image} ${container.applicationId ?? ''} ${container.applicationName ?? ''}`,
    href: `/runtime/containers/${encodeURIComponent(container.id)}`
  }))
  const columns = useMemo<DataGridColumnDef<PlatformContainer>[]>(
    () => [
      {
        id: 'name',
        accessorFn: container => container.names[0] ?? container.shortId,
        header: 'Container',
        size: 320,
        enableHiding: false,
        meta: { compactSlot: 'title', label: 'Container', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className={`grid gap-1 ${styles.settingsStack}`}>
            <ResourceLink
              className='whitespace-normal break-words font-medium'
              href={`/runtime/containers/${encodeURIComponent(row.original.id)}`}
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
        header: 'State',
        size: 128,
        meta: { compactSlot: 'status', label: 'State', skeleton: { kind: 'badge' } },
        cell: ({ row }) => <ContainerStateStatus state={row.original.state} />
      },
      {
        id: 'relation',
        accessorFn: container =>
          relation === 'application'
            ? (container.applicationName ?? container.applicationId ?? 'unmanaged')
            : container.image,
        header: relation === 'application' ? 'Application' : 'Image',
        size: 320,
        meta: {
          compactSlot: 'details',
          label: relation === 'application' ? 'Application' : 'Image',
          skeleton: { kind: relation === 'application' ? 'stacked' : 'text' }
        },
        cell: ({ row }) => {
          const container = row.original
          if (relation === 'application' && container.applicationId) {
            return (
              <ApplicationReference
                id={container.applicationId}
                name={container.applicationName}
              />
            )
          }
          if (relation === 'image' && container.imageId) {
            return (
              <ResourceLink
                href={`/runtime/images/${encodeURIComponent(container.imageId)}`}
                className='whitespace-normal break-words'
              >
                {container.image}
              </ResourceLink>
            )
          }
          return <span className='text-foreground-muted'>{relation === 'image' ? container.image : 'Unmanaged'}</span>
        }
      },
      ...(addresses
        ? [
            {
              id: 'address',
              accessorFn: (container: PlatformContainer) => addresses[container.id]?.ipv4Address ?? '',
              header: 'Address',
              size: 224,
              meta: { compactSlot: 'details', label: 'Address', skeleton: { kind: 'stacked' } },
              cell: ({ row }) => {
                const address = addresses[row.original.id]
                return (
                  <div className={`grid gap-1 ${styles.settingsStack}`}>
                    <span className='font-mono text-sm'>{address?.ipv4Address ?? 'No address'}</span>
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
    [addresses, relation]
  )

  return (
    <DataGridWorkspace
      search={{
        value: searchDraft,
        applied: search,
        scope: 'relatedContainers',
        placeholder: 'Search related containers',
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
        virtualized={{ label: 'Related containers', resetKey: search }}
        getRowId={container => container.id}
        minWidth='48rem'
        emptyState={
          <DataGridEmptyState
            artwork='inventory'
            title='No related containers'
            description='No containers currently use this resource.'
          />
        }
        rowContextMenu={row => (
          <>
            <ContextMenuItem asChild>
              <Link href={`/runtime/containers/${row.original.id}`}>
                <IconEye className='size-4' />
                Details
              </Link>
            </ContextMenuItem>
            {rowMenuItems?.(row.original)}
          </>
        )}
      />
    </DataGridWorkspace>
  )
}

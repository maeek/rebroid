'use client'

import { useMemo, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { ContainerUpdateStatus } from '@/features/platform/components/container-update-status'
import { ContainerMenu } from '@/features/platform/components/runtime-container-menu'
import { ContainerStateStatus } from '@/features/platform/components/runtime-containers-table-parts'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { useContainerUpdates } from '@/features/platform/hooks/use-container-updates'
import { useRuntimeContainerActions } from '@/features/platform/hooks/use-runtime-container-actions'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { dockerRowId, isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { ImageReference } from '@/shared/ui/runtime-image/image-reference'
import { DuplicateContainerDialog } from './container-edit/duplicate-container-dialog'
import { ContainerActionDialog } from './runtime-container-detail/container-action-dialog'
import { RenameContainerDialog } from './runtime-container-detail/rename-container-dialog'
import type { PlatformContainer } from '@/shared/contracts/platform'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const noop = () => undefined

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
  /** What this list adds to the menu of a container, such as Detach. */
  rowMenuItems?: (container: PlatformContainer) => ReactNode
}) => {
  const t = useTranslations('platformDetails.relatedContainers')
  const router = useRouter()
  const { start: startUpdates, phases } = useContainerUpdates(router.refresh)
  const actions = useRuntimeContainerActions<PlatformContainer & { hostId: string }>({
    selectedContainers: [],
    deselectItems: noop,
    refresh: router.refresh,
    startUpdates
  })
  const { rows: visibleContainers, search } = useLocalGridSearch(containers, container => ({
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
        meta: { compactSlot: 'title', label: t('columns.container'), skeleton: { kind: 'stacked', tile: true } },
        cell: ({ row }) => (
          <ResourceNameCell type='container'>
            <div className={`grid gap-1 ${styles.settingsStack}`}>
              <ResourceLink
                className='justify-self-start truncate font-medium'
                href={containerResourceHref({ hostId, id: row.original.id })}
              >
                {row.original.names[0] ?? row.original.shortId}
              </ResourceLink>
              <span className='truncate font-mono text-xs text-foreground-muted'>{row.original.shortId}</span>
            </div>
          </ResourceNameCell>
        )
      },
      {
        id: 'state',
        accessorFn: container => container.state,
        header: t('columns.state'),
        size: 128,
        meta: { compactSlot: 'status', label: t('columns.state'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => {
          const phase = phases.get(dockerRowId({ hostId, id: row.original.id }))
          return phase ? (
            <ContainerUpdateStatus
              container={{}}
              phase={phase}
            />
          ) : (
            <ContainerStateStatus state={row.original.state} />
          )
        }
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
                    <ResourceLink href={imageHref({ hostId, id: container.imageId })}>
                      <ImageReference reference={container.image} />
                    </ResourceLink>
                  )
                }
                return (
                  <span className='text-foreground-muted'>
                    {relation === 'image' ? <ImageReference reference={container.image} /> : t('unmanaged')}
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
                if (!address?.ipv4Address && !address?.macAddress) return <DataGridEmpty />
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
    [addresses, hostId, phases, relation, showsRelation, t]
  )

  return (
    <DataGridWorkspace
      search={{
        ...search,
        scope: 'relatedContainers',
        placeholder: t('searchPlaceholder')
      }}
      disabled={loading}
    >
      <DataGrid
        loading={loading}
        columns={columns}
        data={visibleContainers}
        virtualized={{ label: t('label'), resetKey: search.applied }}
        getRowId={container => container.id}
        minWidth='48rem'
        emptyState={
          <DataGridEmptyState
            artwork='inventory'
            title={t('emptyTitle')}
            description={t('emptyDescription')}
          />
        }
        rowContextMenu={row => {
          const container = { ...row.original, hostId }
          return (
            <ContainerMenu
              container={container}
              busy={actions.busyId !== null || phases.has(dockerRowId(container))}
              onInstantAction={action => void actions.runInstantAction(action, container)}
              onRename={() => actions.renameContainer(container)}
              onDuplicate={() => actions.duplicateContainer(container)}
              onAction={action => actions.askContainerAction(action, container)}
            >
              {rowMenuItems?.(row.original)}
            </ContainerMenu>
          )
        }}
      />
      <ContainerActionDialog
        action={actions.pendingAction?.type ?? null}
        name={actions.pendingAction?.container.names[0] ?? actions.pendingAction?.container.shortId ?? ''}
        pending={Boolean(actions.pendingAction && actions.busyId === dockerRowId(actions.pendingAction.container))}
        forceRemove={actions.forceRemove}
        onForceRemoveChange={actions.setForceRemove}
        onConfirm={() => void actions.runContainerAction()}
        onClose={actions.dismissContainerAction}
      />
      <RenameContainerDialog
        target={actions.renaming}
        onClose={actions.closeRename}
        onRenamed={actions.refresh}
      />
      <DuplicateContainerDialog
        target={actions.duplicating}
        onClose={actions.closeDuplicate}
        onCreated={actions.refresh}
      />
    </DataGridWorkspace>
  )
}

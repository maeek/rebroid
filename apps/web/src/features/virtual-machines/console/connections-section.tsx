'use client'

import { useMemo, useState } from 'react'
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { sendBff } from '@/lib/http/bff'
import { virtualMachineConnectionsId } from '@/shared/model/machines/virtual-machine-links'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { ConnectionDialog, protocolNames, type ConnectionFormProps } from './connection-dialog'
import { connectionsRoute, machineConnectionsQuery } from './use-machine-connections'
import type { MachineConnectionAbilities } from '@/shared/permissions/machine-connections'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections'

/** The connections linked to a machine. Whoever can use them sees the list, and its owner and administrators edit it. */
export const ConnectionsSection = ({
  hostId,
  uuid,
  hostKind,
  abilities: { manage, typeAddress }
}: Pick<ConnectionFormProps, 'hostId' | 'uuid' | 'hostKind'> & { abilities: MachineConnectionAbilities }) => {
  const t = useTranslations('virtualMachines.console.connections')
  const failure = useFailureText()
  const queryClient = useQueryClient()
  const { data, isPending, isFetching, error, refetch } = useQuery(machineConnectionsQuery(hostId, uuid))
  const [editing, setEditing] = useState<{ connection: MachineConnection | null } | null>(null)
  const [deleting, setDeleting] = useState<MachineConnection | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const columns = useMemo<DataGridColumnDef<MachineConnection>[]>(
    () => [
      {
        id: 'name',
        accessorFn: connection => connection.name,
        header: t('columns.name'),
        size: 256,
        enableSorting: false,
        enableHiding: false,
        meta: { label: t('columns.name'), mobile: 'title', skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => (
          <span className='min-w-0 whitespace-normal font-medium [overflow-wrap:anywhere]'>{row.original.name}</span>
        )
      },
      {
        id: 'protocol',
        accessorFn: connection => connection.protocol,
        header: t('columns.protocol'),
        size: 112,
        enableSorting: false,
        meta: { label: t('columns.protocol'), mobile: 'trailing', skeleton: { kind: 'text', width: 'w-10' } },
        cell: ({ row }) => protocolNames[row.original.protocol] ?? row.original.protocol
      },
      {
        id: 'address',
        accessorFn: connection => connection.host ?? '',
        header: t('columns.address'),
        size: 256,
        enableSorting: false,
        meta: { label: t('columns.address'), mobile: 'subtitle', skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row }) =>
          row.original.host === null ? (
            <span className='text-foreground-muted'>{t('foundAddress')}</span>
          ) : (
            <span
              className='block truncate font-mono text-xs'
              title={row.original.host}
            >
              {row.original.host}
            </span>
          )
      },
      {
        id: 'port',
        accessorFn: connection => connection.port,
        header: t('columns.port'),
        size: 96,
        enableSorting: false,
        meta: {
          label: t('columns.port'),
          mobile: 'subtitle',
          showCompactLabel: true,
          skeleton: { kind: 'text', width: 'w-10' }
        },
        cell: ({ row }) => <span className='font-mono text-xs'>{row.original.port}</span>
      }
    ],
    [t]
  )

  const remove = async () => {
    if (!deleting || deletePending) return
    setDeletePending(true)
    setDeleteError('')
    try {
      await sendBff(`${connectionsRoute(hostId, uuid)}/${encodeURIComponent(deleting.id)}`, {}, 'DELETE')
      setDeleting(null)
      await queryClient.invalidateQueries({ queryKey: machineConnectionsQuery(hostId, uuid).queryKey })
    } catch (caught) {
      setDeleteError(failure.message(caught))
    } finally {
      setDeletePending(false)
    }
  }
  const askDelete = (connection: MachineConnection) => {
    setDeleteError('')
    setDeleting(connection)
  }

  // Someone who cannot add one learns nothing from an empty list.
  if (!manage && data?.connections.length === 0) return null
  return (
    <Section
      id={virtualMachineConnectionsId}
      className='scroll-mt-4'
      surface='plain'
      title={t('title')}
      description={t('description')}
      actions={
        manage ? (
          <Button
            type='button'
            size='sm'
            variant='secondary'
            disabled={!data}
            onClick={() => setEditing({ connection: null })}
          >
            <IconPlus className='size-4' />
            {t('add')}
          </Button>
        ) : undefined
      }
    >
      {error && !data ? (
        <Notice
          tone='warning'
          title={t('readFailed')}
          description={failure.message(error)}
          retry={{ onRetry: () => void refetch(), pending: isFetching }}
        />
      ) : (
        <DataGrid
          loading={isPending ? { rowCount: 1 } : false}
          columns={columns}
          data={data?.connections ?? []}
          getRowId={connection => connection.id}
          emptyState={
            <DataGridEmptyState
              artworkSize='panel'
              headingLevel={3}
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          }
          rowQuickAction={
            manage
              ? ({ original }) => (
                  <RowActionButton
                    label={t('editNamed', { name: original.name })}
                    onClick={() => setEditing({ connection: original })}
                  >
                    <IconEdit className='size-4' />
                  </RowActionButton>
                )
              : undefined
          }
          rowContextMenu={
            manage
              ? ({ original }) => (
                  <>
                    <ContextMenuItem onSelect={() => setEditing({ connection: original })}>
                      <IconEdit className='size-4' />
                      {t('edit')}
                    </ContextMenuItem>
                    <ContextMenuItem
                      variant='danger'
                      onSelect={() => askDelete(original)}
                    >
                      <IconTrash className='size-4' />
                      {t('delete')}
                    </ContextMenuItem>
                  </>
                )
              : undefined
          }
        />
      )}
      {editing && data ? (
        <ConnectionDialog
          key={editing.connection?.id ?? 'new'}
          hostId={hostId}
          uuid={uuid}
          hostKind={hostKind}
          reach={data}
          mayType={typeAddress}
          connection={editing.connection}
          onClosed={() => setEditing(null)}
        />
      ) : null}
      <ConfirmMutationDialog
        open={deleting !== null}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        description={t('deleteDescription')}
        confirmLabel={t('delete')}
        pendingLabel={t('deleting')}
        pending={deletePending}
        error={deleteError}
        onOpenChange={open => {
          if (!open && !deletePending) setDeleting(null)
        }}
        onConfirm={() => void remove()}
      />
    </Section>
  )
}

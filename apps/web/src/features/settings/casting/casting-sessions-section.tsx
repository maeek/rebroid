import { useMemo } from 'react'
import { IconDeviceMobile, IconPlugConnectedX } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilters } from '@/shared/ui/data-grid/data-grid-filters'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { castingDeviceHref, createCastingSessionColumns } from './casting-sessions-grid'
import { activeStatuses } from './casting-sidecar-utils'
import type { CastingApplication } from './casting-sidecar-utils'
import type { CastingSidecarController } from './use-casting-sidecar-controller'

export const CastingSessionsSection = ({
  loading = false,
  controller,
  applications,
  owners,
  emptyDescription
}: {
  loading?: boolean
  controller: CastingSidecarController
  applications: CastingApplication[]
  owners: Array<{ id: string; name: string }>
  emptyDescription?: string
}) => {
  const t = useTranslations('settingsCasting.sessions')
  const {
    sessions,
    search,
    filters: { status: statusFilter, device: applicationFilter, owner: ownerFilter },
    setFilters,
    resetFilters,
    selectedIds,
    setSelectedIds,
    pendingEndSessions,
    setPendingEndSessions,
    appsById,
    selectedSessions,
    visibleSessions,
    busy,
    endSessions
  } = controller
  const ownerNames = useMemo(() => new Map(owners.map(owner => [owner.id, owner.name])), [owners])
  const columns = useMemo(() => createCastingSessionColumns({ appsById, ownerNames, t }), [appsById, ownerNames, t])
  const statusLabel = (status: string) => t('statusValue', { status })
  const deviceNames = new Map(applications.map(device => [device.id, device.name]))
  for (const session of sessions) {
    if (session.provider === 'external' && session.applicationId) {
      deviceNames.set(session.applicationId, session.deviceName ?? session.applicationId)
    }
  }
  const canEndSelected = controller.health.ok || selectedSessions.every(session => session.provider === 'external')
  const canEndPending = controller.health.ok || pendingEndSessions.every(session => session.provider === 'external')

  return (
    <>
      <DataGridWorkspace
        sectionTitle={t('title')}
        search={{
          ...search,
          locallyByDefault: true,
          scope: 'sessions',
          placeholder: t('searchPlaceholder')
        }}
        filter={dataGridFilters(
          [
            {
              id: 'status',
              label: t('status'),
              allLabel: t('anyStatus'),
              value: statusFilter,
              onChange: status => setFilters({ status }),
              options: Array.from(new Set(sessions.map(session => session.status)), status => ({
                value: status,
                label: statusLabel(status)
              })),
              missingLabel: statusLabel(statusFilter)
            },
            {
              id: 'application',
              label: t('device'),
              allLabel: t('anyDevice'),
              value: applicationFilter,
              onChange: device => setFilters({ device }),
              options: Array.from(deviceNames, ([id, name]) => ({ value: id, label: name })),
              missingLabel: loading ? '…' : undefined
            },
            {
              id: 'owner',
              label: t('owner'),
              allLabel: t('anyOwner'),
              value: ownerFilter,
              onChange: owner => setFilters({ owner }),
              options: owners.map(owner => ({ value: owner.id, label: owner.name })),
              missingLabel: loading ? '…' : undefined
            }
          ],
          { onReset: resetFilters }
        )}
        selection={{
          count: selectedSessions.length,
          bulkActions: [
            {
              id: 'end',
              icon: IconPlugConnectedX,
              label: t('endSelected', { count: selectedSessions.length }),
              menuLabel: t('endSelectedMenu', { count: selectedSessions.length }),
              tone: 'danger',
              disabled: busy !== null || selectedSessions.length === 0,
              disabledReason: canEndSelected ? null : t('serviceUnavailable'),
              onSelect: () => setPendingEndSessions(selectedSessions)
            }
          ]
        }}
        disabled={loading || (!controller.health.ok && !sessions.some(session => session.provider === 'external'))}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={visibleSessions}
          virtualized={{
            label: t('gridLabel'),
            resetKey: JSON.stringify([search.applied, statusFilter, applicationFilter, ownerFilter])
          }}
          focusRow={controller.focusRow}
          getRowId={session => session.id}
          sorting={[{ id: 'lastActivityAt', desc: true }]}
          selection={{ disabled: loading, selectAllLimit: 100, selectedIds, onSelectedIdsChange: setSelectedIds }}
          minWidth='76rem'
          emptyState={
            <DataGridEmptyState
              artwork='external-devices'
              title={t('emptyTitle')}
              description={emptyDescription ?? t('emptyDescription')}
            />
          }
          rowContextMenu={row => {
            const session = row.original
            const canEnd = activeStatuses.has(session.status)
            if (!session.applicationId && !canEnd) return null
            return (
              <>
                {session.applicationId ? (
                  <ContextMenuItem asChild>
                    <Link href={castingDeviceHref(session.provider, session.applicationId)}>
                      <IconDeviceMobile className='size-4' />
                      {t('openDevice')}
                    </Link>
                  </ContextMenuItem>
                ) : null}
                {canEnd ? (
                  <>
                    {session.applicationId ? <ContextMenuSeparator /> : null}
                    <ContextMenuItem
                      variant='danger'
                      disabled={busy !== null}
                      disabledReason={
                        controller.health.ok || session.provider === 'external' ? null : t('serviceUnavailable')
                      }
                      onSelect={() => setPendingEndSessions([session])}
                    >
                      <IconPlugConnectedX className='size-4' />
                      {t('endSession')}
                    </ContextMenuItem>
                  </>
                ) : null}
              </>
            )
          }}
        />
      </DataGridWorkspace>
      <ConfirmMutationDialog
        open={pendingEndSessions.length > 0}
        title={t('confirmTitle', { count: pendingEndSessions.length })}
        description={t('confirmDescription')}
        tone='warning'
        confirmLabel={t('confirmLabel', { count: pendingEndSessions.length })}
        pendingLabel={t('ending')}
        pending={busy !== null}
        confirmDisabled={!canEndPending}
        onOpenChange={open => {
          if (!open) setPendingEndSessions([])
        }}
        onConfirm={() => void endSessions()}
      />
    </>
  )
}

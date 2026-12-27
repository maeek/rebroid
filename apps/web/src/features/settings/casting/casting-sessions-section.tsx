import { useMemo } from 'react'
import { IconDeviceMobile, IconPlugConnectedX } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridFilterChips } from '@/shared/ui/data-grid/data-grid-filter-select'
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
    setSearch,
    submittedSearch,
    setSubmittedSearch,
    statusFilter,
    setStatusFilter,
    applicationFilter,
    setApplicationFilter,
    ownerFilter,
    setOwnerFilter,
    sorting,
    setSorting,
    selectedIds,
    setSelectedIds,
    pendingEndSessions,
    setPendingEndSessions,
    appsById,
    selectedSessions,
    sortedSessions,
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
          value: search,
          applied: submittedSearch,
          locallyByDefault: true,
          scope: 'sessions',
          placeholder: t('searchPlaceholder'),
          items: controller.searchItems,
          onChange: setSearch,
          onSubmit: value => setSubmittedSearch(value.trim())
        }}
        filter={{
          content: (
            <>
              <DataGridFilterSelect
                id='casting-session-status'
                label={t('status')}
                value={statusFilter}
                onChange={setStatusFilter}
                allLabel={t('anyStatus')}
                options={Array.from(new Set(sessions.map(session => session.status)), status => ({
                  value: status,
                  label: statusLabel(status)
                }))}
              />
              <DataGridFilterSelect
                id='casting-session-application'
                label={t('device')}
                value={applicationFilter}
                onChange={setApplicationFilter}
                allLabel={t('anyDevice')}
                options={Array.from(deviceNames, ([id, name]) => ({ value: id, label: name }))}
              />
              <DataGridFilterSelect
                id='casting-session-owner'
                label={t('owner')}
                value={ownerFilter}
                onChange={setOwnerFilter}
                allLabel={t('anyOwner')}
                options={owners.map(owner => ({ value: owner.id, label: owner.name }))}
              />
            </>
          ),
          active: dataGridFilterChips([
            {
              id: 'status',
              label: t('status'),
              value: statusFilter,
              valueLabel: statusLabel(statusFilter),
              onClear: () => setStatusFilter('all')
            },
            {
              id: 'application',
              label: t('device'),
              value: applicationFilter,
              valueLabel: deviceNames.get(applicationFilter) ?? applicationFilter,
              onClear: () => setApplicationFilter('all')
            },
            {
              id: 'owner',
              label: t('owner'),
              value: ownerFilter,
              valueLabel: ownerNames.get(ownerFilter) ?? ownerFilter,
              onClear: () => setOwnerFilter('all')
            }
          ]),
          onReset: () => {
            setStatusFilter('all')
            setApplicationFilter('all')
            setOwnerFilter('all')
          }
        }}
        selection={{
          count: selectedSessions.length,
          actions: (
            <Button
              type='button'
              variant='danger-ghost'
              disabled={busy !== null || !canEndSelected || selectedSessions.length === 0}
              onClick={() => setPendingEndSessions(selectedSessions)}
            >
              {t('endSelected', { count: selectedSessions.length })}
            </Button>
          )
        }}
        disabled={loading || (!controller.health.ok && !sessions.some(session => session.provider === 'external'))}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sortedSessions}
          virtualized={{
            label: t('gridLabel'),
            resetKey: JSON.stringify([submittedSearch, statusFilter, applicationFilter, ownerFilter])
          }}
          focusRow={controller.focusRow}
          getRowId={session => session.id}
          sorting={sorting}
          onSortingChange={setSorting}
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
            const hasBulkSelection = selectedIds.has(session.id) && selectedSessions.length > 1
            const canEnd = activeStatuses.has(session.status)
            if (!hasBulkSelection && !session.applicationId && !canEnd) return null
            return (
              <>
                {hasBulkSelection ? (
                  <>
                    <ContextMenuItem
                      variant='danger'
                      disabled={busy !== null}
                      disabledReason={canEndSelected ? null : t('serviceUnavailable')}
                      onSelect={() => setPendingEndSessions(selectedSessions)}
                    >
                      <IconPlugConnectedX className='size-4' />
                      {t('endSelectedMenu', { count: selectedSessions.length })}
                    </ContextMenuItem>
                    {session.applicationId || canEnd ? <ContextMenuSeparator /> : null}
                  </>
                ) : null}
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

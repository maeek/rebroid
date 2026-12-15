import { useMemo } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import {
  DataGridFilterSelect,
  dataGridFilterChips,
  dataGridFilterValueOptions
} from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { createCastingSessionColumns } from './casting-sessions-grid'
import { activeStatuses } from './casting-sidecar-utils'
import type { CastingApplication } from './casting-sidecar-utils'
import type { CastingSidecarController } from './use-casting-sidecar-controller'

export const CastingSessionsSection = ({
  loading = false,
  controller,
  applications,
  owners,
  emptyDescription = 'Open an app in the viewer to start a session.'
}: {
  loading?: boolean
  controller: CastingSidecarController
  applications: CastingApplication[]
  owners: Array<{ id: string; name: string }>
  emptyDescription?: string
}) => {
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
  const columns = useMemo(() => createCastingSessionColumns({ appsById, ownerNames }), [appsById, ownerNames])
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
        sectionTitle='Sessions'
        search={{
          value: search,
          applied: submittedSearch,
          locallyByDefault: true,
          scope: 'sessions',
          placeholder: 'Search sessions',
          items: controller.searchItems,
          onChange: setSearch,
          onSubmit: value => setSubmittedSearch(value.trim())
        }}
        filter={{
          content: (
            <>
              <DataGridFilterSelect
                id='casting-session-status'
                label='Status'
                value={statusFilter}
                onChange={setStatusFilter}
                allLabel='Any status'
                options={dataGridFilterValueOptions(new Set(sessions.map(session => session.status)))}
              />
              <DataGridFilterSelect
                id='casting-session-application'
                label='Device'
                value={applicationFilter}
                onChange={setApplicationFilter}
                allLabel='Any device'
                options={Array.from(deviceNames, ([id, name]) => ({ value: id, label: name }))}
              />
              <DataGridFilterSelect
                id='casting-session-owner'
                label='Owner'
                value={ownerFilter}
                onChange={setOwnerFilter}
                allLabel='Any owner'
                options={owners.map(owner => ({ value: owner.id, label: owner.name }))}
              />
            </>
          ),
          active: dataGridFilterChips([
            { id: 'status', label: 'Status', value: statusFilter, onClear: () => setStatusFilter('all') },
            {
              id: 'application',
              label: 'Device',
              value: applicationFilter,
              valueLabel: deviceNames.get(applicationFilter) ?? applicationFilter,
              onClear: () => setApplicationFilter('all')
            },
            {
              id: 'owner',
              label: 'Owner',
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
              variant='secondary'
              disabled={busy !== null || !canEndSelected || selectedSessions.length === 0}
              onClick={() => setPendingEndSessions(selectedSessions)}
            >
              End {selectedSessions.length || ''} session{selectedSessions.length === 1 ? '' : 's'}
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
            label: 'Casting sessions',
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
              title='No viewer sessions'
              description={emptyDescription}
            />
          }
          rowContextMenu={row => {
            const hasBulkSelection = selectedIds.has(row.original.id) && selectedSessions.length > 1
            return (
              <>
                {hasBulkSelection ? (
                  <ContextMenuItem
                    disabled={busy !== null || !canEndSelected}
                    onSelect={() => setPendingEndSessions(selectedSessions)}
                  >
                    <IconTrash className='size-4' />
                    End selected ({selectedSessions.length})
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  disabled={
                    busy !== null ||
                    (!controller.health.ok && row.original.provider !== 'external') ||
                    !activeStatuses.has(row.original.status)
                  }
                  onSelect={() => setPendingEndSessions([row.original])}
                >
                  <IconTrash className='size-4' />
                  End session
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
      <ConfirmMutationDialog
        open={pendingEndSessions.length > 0}
        title={
          pendingEndSessions.length === 1
            ? 'End display session?'
            : `End ${pendingEndSessions.length} display sessions?`
        }
        description='This disconnects the selected viewers. Their devices remain running.'
        tone='warning'
        confirmLabel={pendingEndSessions.length === 1 ? 'End session' : 'End sessions'}
        pendingLabel='Ending…'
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

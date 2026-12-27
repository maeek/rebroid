'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { AdoptMachineDialog, type AdoptDialogMode } from '@/shared/machine-actions/virtual-machine/adopt-machine-dialog'
import { DeleteMachineDialog } from '@/shared/machine-actions/virtual-machine/delete-machine-dialog'
import { MachineDetailsDialog } from '@/shared/machine-actions/virtual-machine/machine-details-dialog'
import { ReleaseMachineDialog } from '@/shared/machine-actions/virtual-machine/release-machine-dialog'
import { useMachineOwnership } from '@/shared/machine-actions/virtual-machine/use-machine-ownership'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { useQueriesRefresh, VmInventoryPage } from '../grid/vm-inventory-page'
import { RawMachinesGrid } from './raw-machines-grid'
import type { VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

const emptyList: VirtualMachineList = { hosts: [], machines: [] }

const refreshedQueries = [virtualMachineListQueryKey]

const Content = ({
  list,
  accounts,
  loading,
  host
}: {
  list: VirtualMachineList
  accounts: readonly VirtualMachineAccount[]
  loading: boolean
  host?: string
}) => {
  const router = useRouter()
  const runner = useVirtualMachineActionRunner()
  const ownership = useMachineOwnership(accounts)
  const [owning, setOwning] = useState<{ machine: VirtualMachineSummary; mode: AdoptDialogMode } | null>(null)
  const [releasing, setReleasing] = useState<VirtualMachineSummary | null>(null)
  const [editing, setEditing] = useState<VirtualMachineSummary | null>(null)
  // The machine stays while its dialog closes.
  const [deletion, setDeletion] = useState<{ machine: VirtualMachineSummary; open: boolean } | null>(null)
  return (
    <>
      <HostReadStatusNotices hosts={list.hosts} />
      <RawMachinesGrid
        machines={list.machines}
        hosts={list.hosts}
        accounts={accounts}
        runner={runner}
        loading={loading}
        initialHost={host}
        onOpen={machine => router.push(virtualMachineHref(machine.hostId, machine.uuid))}
        handlers={{
          onAdopt: machine => setOwning({ machine, mode: 'adopt' }),
          onChangeOwner: machine => setOwning({ machine, mode: 'transfer' }),
          onRelease: setReleasing,
          onEditDetails: setEditing,
          onDelete: machine => setDeletion({ machine, open: true })
        }}
      />
      {owning ? (
        <AdoptMachineDialog
          key={`${owning.machine.hostId}/${owning.machine.uuid}/${owning.mode}`}
          machine={owning.machine}
          mode={owning.mode}
          accounts={accounts}
          ownership={ownership}
          onClosed={() => setOwning(null)}
        />
      ) : null}
      <ReleaseMachineDialog
        machine={releasing}
        accounts={accounts}
        ownership={ownership}
        onClose={() => setReleasing(null)}
      />
      {editing ? (
        <MachineDetailsDialog
          key={`${editing.hostId}/${editing.uuid}`}
          runner={runner}
          machine={editing}
          onClosed={() => setEditing(null)}
        />
      ) : null}
      {deletion ? (
        <DeleteMachineDialog
          key={`${deletion.machine.hostId}/${deletion.machine.uuid}`}
          machine={deletion.machine}
          open={deletion.open}
          onOpenChange={open => setDeletion({ ...deletion, open })}
        />
      ) : null}
    </>
  )
}

/** Administration → Virtual machines → Machines: every libvirt machine on every host, owned or not. */
export const RawMachinesPageClient = ({
  initialList,
  accounts = [],
  loading = false,
  host,
  requestId
}: {
  /** The `?host=` filter the page was opened with. */
  host?: string
  initialList?: VirtualMachineList
  accounts?: readonly VirtualMachineAccount[]
  loading?: boolean
  /** Set when the first read failed; the page shows the failure instead of an empty list. */
  requestId?: string
}) => {
  const t = useTranslations('virtualMachines.admin.machines.page')
  const failed = !loading && !initialList
  const live = useStreamLive()
  // The stream keeps this current; the server's read is what shows before its first snapshot.
  const { data: list = emptyList } = useQuery({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    initialData: initialList,
    enabled: !loading,
    staleTime: live ? Infinity : 60_000,
    refetchOnWindowFocus: false
  })
  const refresh = useQueriesRefresh(refreshedQueries, list)
  return (
    <VmInventoryPage
      page='/admin/virtual-machines/machines'
      description={t('description')}
      refresh={loading ? undefined : refresh}
    >
      {failed ? (
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailureTitle')}
          description={t('loadFailureDescription')}
        />
      ) : (
        <Content
          list={list}
          accounts={accounts}
          loading={loading}
          host={host}
        />
      )}
    </VmInventoryPage>
  )
}

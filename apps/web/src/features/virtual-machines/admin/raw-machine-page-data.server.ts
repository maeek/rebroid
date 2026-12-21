import { cache } from 'react'
import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { loadMachineHardwareLinks } from '../hardware-links.server'
import { loadMachineXml } from '../machine-xml.server'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

/** One read of the machine per request, shared by its layout and the section below it. */
const readRawMachine = cache(async (hostId: string, uuid: string) =>
  readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true }).catch(error => {
    unstable_rethrow(error)
    // A host or UUID that is not valid has no machine to show.
    if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
    throw error
  })
)

/** The frame's data: the machine and the accounts that can own it. Read once while the sections change. */
export const loadRawMachineFrameData = async (hostId: string, uuid: string) => {
  await requireAdmin()
  const [detail, accounts] = await Promise.all([readRawMachine(hostId, uuid), listVirtualMachineAccounts()])
  if (detail === null || (!detail.ok && detail.failure.kind === 'missing')) notFound()
  if (!detail.ok) return { requestId: detail.failure.requestId }
  return { detail: detail.data, accounts }
}

/** What one section needs beyond the frame: the XML for the sections that show or read it, and hardware links. */
export const loadRawMachineSectionData = async (hostId: string, uuid: string, view: VirtualMachineView) => {
  await requireAdmin()
  const linked = view === 'devices' || view === 'xml'
  const [xml, detail] = await Promise.all([
    // The overview and Devices read platform facts from the XML; XML and Recovery show it.
    view === 'overview' || linked || view === 'recovery' ? loadMachineXml(hostId, uuid) : undefined,
    linked || view === 'activity' ? readRawMachine(hostId, uuid) : null
  ])
  const machine = detail?.ok ? detail.data.machine : null
  const links = machine && linked ? await loadMachineHardwareLinks(machine) : undefined
  return { xml, links, machine }
}

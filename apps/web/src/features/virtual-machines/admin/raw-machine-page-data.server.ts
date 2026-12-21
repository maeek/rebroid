import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachine } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import { loadMachineHardwareLinks } from '../hardware-links.server'
import { loadMachineXml } from '../machine-xml.server'
import type { VirtualMachineView } from '@/shared/model/machines/virtual-machine-links'

export const loadRawMachinePageData = async (hostId: string, uuid: string, view: VirtualMachineView) => {
  await requireAdmin()
  const [detail, xml, accounts] = await Promise.all([
    readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true }).catch(error => {
      unstable_rethrow(error)
      // A host or UUID that is not valid has no machine to show.
      if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
      throw error
    }),
    view === 'activity' ? undefined : loadMachineXml(hostId, uuid),
    listVirtualMachineAccounts()
  ])
  if (detail === null || (!detail.ok && detail.failure.kind === 'missing')) notFound()
  if (!detail.ok) return { requestId: detail.failure.requestId, xml, accounts }
  const links = view === 'devices' || view === 'xml' ? await loadMachineHardwareLinks(detail.data.machine) : undefined
  return { detail: detail.data, xml, accounts, links }
}

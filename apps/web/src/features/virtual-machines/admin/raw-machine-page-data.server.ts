import { notFound, unstable_rethrow } from 'next/navigation'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readMachine, readMachineXml } from '@/server/orchestrator/virtual-machines/reads'
import { listVirtualMachineAccounts } from '@/server/users/virtual-machine-owners'
import type { RawMachineXml } from './raw-machine-page-client'

/** The domain XML, or the reason there is none: a failed read never fails the page. */
const loadXml = async (hostId: string, uuid: string): Promise<RawMachineXml> => {
  try {
    return { xml: await readMachineXml(hostId, uuid) }
  } catch (error) {
    unstable_rethrow(error)
    return error instanceof PublicActionError && error.status === 403 ? { restricted: true } : { failed: true }
  }
}

export const loadRawMachinePageData = async (hostId: string, uuid: string) => {
  await requireAdmin()
  const [detail, xml, accounts] = await Promise.all([
    readOrchestratorPage(() => readMachine(hostId, uuid), { allowMissing: true }).catch(error => {
      unstable_rethrow(error)
      // A host or UUID that is not valid has no machine to show.
      if (error instanceof PublicActionError && (error.status === 400 || error.status === 404)) return null
      throw error
    }),
    loadXml(hostId, uuid),
    listVirtualMachineAccounts()
  ])
  if (detail === null || (!detail.ok && detail.failure.kind === 'missing')) notFound()
  return detail.ok ? { detail: detail.data, xml, accounts } : { requestId: detail.failure.requestId, xml, accounts }
}

import { unstable_rethrow } from 'next/navigation'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readMachineXml } from '@/server/orchestrator/virtual-machines/reads'
import type { RawMachineXml } from './admin/raw-machine-page-client'

/** The domain XML, or the reason there is none: a failed read never fails the page. */
export const loadMachineXml = async (hostId: string, uuid: string): Promise<RawMachineXml> => {
  try {
    return { xml: await readMachineXml(hostId, uuid) }
  } catch (error) {
    unstable_rethrow(error)
    return error instanceof PublicActionError && error.status === 403 ? { restricted: true } : { failed: true }
  }
}

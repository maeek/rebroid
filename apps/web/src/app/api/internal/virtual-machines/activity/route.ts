import { internalRouteHeaders, readInternalJson, runInternalRoute } from '@/server/http/internal-route'
import {
  parseVirtualMachineReport,
  recordVirtualMachineActivity
} from '@/server/orchestrator/virtual-machines/activity'

/**
 * The orchestrator reports here what happened to virtual machines: the actions Rebroid ran, with their actor, and
 * changes made outside Rebroid. It keeps a report until this route answers 200.
 */
export const POST = (request: Request) =>
  runInternalRoute(request, {
    input: async () => parseVirtualMachineReport(await readInternalJson(request)),
    handle: async report => Response.json(await recordVirtualMachineActivity(report), { headers: internalRouteHeaders })
  })

import { runRouteHandler } from '@/server/http/route-handler'
import { readBusyMachines } from '@/server/orchestrator/automations/busy-machines-query'

/** The machines that a run holds now, which every place that shows a machine's state marks. */
export const GET = () => runRouteHandler(() => readBusyMachines('api'))

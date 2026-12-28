import { machineRoute } from '@/server/http/machine-route'
import { readRemoteDesktopInfo } from '@/server/orchestrator/virtual-machines/rdp'

export const GET = machineRoute(readRemoteDesktopInfo)

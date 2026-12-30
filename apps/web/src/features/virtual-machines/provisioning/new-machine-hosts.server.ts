import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readHosts } from '@/server/orchestrator/virtual-machines/reads'
import { streamed } from '@/server/streamed'
import type { NewMachineHosts } from './use-machine-host'

/** The agents that a machine or a template can be for. The form does not wait for them. */
export const loadNewMachineHosts = (): Promise<NewMachineHosts> =>
  streamed(
    readOrchestratorPage(async () =>
      (await readHosts()).map(host => ({ id: host.id, name: host.name, connected: host.state.state === 'connected' }))
    )
  )

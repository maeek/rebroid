import 'server-only'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { streamed } from '@/server/streamed'
import { loadServiceContainers } from './service-containers'
import type { OrchestratorHealth, ServiceContainers } from '@/shared/contracts/diagnostics'

/** The health of a service, or undefined when it could not be read. Its settings do not wait for it. */
export const streamServiceHealth = (health: Promise<OrchestratorHealth>, service: 'firewall' | 'ocr') =>
  streamed(readOrchestratorPage(() => health).then(read => (read.ok ? read.data.services[service] : undefined)))

/** The container a service runs in, for a link. The container engine may take its time, so nothing waits for it. */
export const streamServiceContainer = (
  health: Promise<OrchestratorHealth>,
  service: keyof ServiceContainers,
  options?: Parameters<typeof loadServiceContainers>[1]
) =>
  streamed(
    readOrchestratorPage(async () => loadServiceContainers(await health, options)).then(read =>
      read.ok ? read.data[service] : undefined
    )
  )

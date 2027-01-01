import 'server-only'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { orchestratorDiagnosticsClient } from '@/server/orchestrator/diagnostics/client'

export const readDockerMetrics = async (signal?: AbortSignal) => {
  await requireActingAdmin('api')
  return orchestratorDiagnosticsClient.dockerMetrics(signal)
}

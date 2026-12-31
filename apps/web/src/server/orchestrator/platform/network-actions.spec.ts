import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorPlatformClient } from './client'
import { connectPlatformNetworkContainerAction } from './network-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('./client', () => ({ orchestratorPlatformClient: { connectPlatformNetworkContainer: vi.fn() } }))

const connect = vi.mocked(orchestratorPlatformClient.connectPlatformNetworkContainer)
const network = { hostId: 'local', id: 'shop' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
})

it('says why it was refused, and audits nothing', async () => {
  const message = '172.20.0.1 is the gateway of shop.'
  const refuse = (code: string) =>
    connect.mockRejectedValueOnce(new OrchestratorRequestError(message, 409, 'request-1', { code }))
  const input = { containerId: 'web', ipv4Address: '172.20.0.1' }
  refuse('docker_change_failed')
  await expect(connectPlatformNetworkContainerAction({ ...network, ...input })).resolves.toMatchObject({
    ok: false,
    error: { message }
  })
  refuse('agent_outdated')
  await expect(connectPlatformNetworkContainerAction({ ...network, ...input })).resolves.toMatchObject({
    ok: false,
    error: { messageKey: 'errors.orchestrator.agent_outdated' }
  })
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

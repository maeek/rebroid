import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({
  hasInternalSecret: vi.fn(),
  recordAuditEvent: vi.fn()
}))

vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: mocks.hasInternalSecret }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: mocks.recordAuditEvent }))

const replaced = {
  type: 'container-replaced',
  gatewayId: '5f0c3f4e-7f3a-4a43-9b6e-2f2d0b1c9a11',
  gatewayName: 'Sweden VPN',
  previousContainerId: 'a'.repeat(64),
  containerId: 'b'.repeat(64),
  at: '2026-12-13T10:00:00.000Z'
}

const report = (body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3101/api/internal/egress-gateways/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.hasInternalSecret.mockReturnValue(true)
})

describe('egress gateway events from the orchestrator', () => {
  it('audits that a new container now backs a gateway', async () => {
    const response = await report(replaced)

    expect(response.status).toBe(204)
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith({
      actorUserId: null,
      actorLabel: 'Orchestrator',
      category: 'network',
      action: 'egress_gateway.container_replaced',
      resourceType: 'egress_gateway',
      resourceId: replaced.gatewayId,
      resourceLabel: 'Sweden VPN',
      outcome: 'success',
      details: {
        previousContainerId: replaced.previousContainerId,
        containerId: replaced.containerId,
        at: replaced.at
      }
    })
  })

  it('rejects callers without the internal secret and malformed or unknown events', async () => {
    expect((await report({ ...replaced, type: 'deleted' })).status).toBe(400)
    expect((await report({ ...replaced, containerId: 'not a container id' })).status).toBe(400)
    expect((await report({ ...replaced, gatewayName: 'x'.repeat(200) })).status).toBe(400)
    mocks.hasInternalSecret.mockReturnValue(false)
    expect((await report(replaced)).status).toBe(401)
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled()
  })
})

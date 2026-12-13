import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { requireFeature } from '../features'
import {
  createEgressGatewayAction,
  deleteEgressGatewayAction,
  listEgressGatewayCandidatesAction,
  renameEgressGatewayAction,
  testEgressGatewayAction
} from './actions'
import { orchestratorEgressGatewaysClient } from './client'
import type { EgressGateway } from '@/shared/contracts/egress-gateways'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: vi.fn(() => Promise.resolve('request-1')) }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('../shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorEgressGatewaysClient: {
    list: vi.fn(),
    candidates: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
    remove: vi.fn(),
    test: vi.fn()
  }
}))

const client = vi.mocked(orchestratorEgressGatewaysClient)

const gateway: EgressGateway = {
  id: 'gw-1',
  name: 'Sweden VPN',
  sourceType: 'container',
  containerName: 'gluetun',
  containerId: 'c0ffee',
  state: 'connected',
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z'
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin-1', name: 'Ada', username: 'ada' } as never)
})

const auditedAction = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.action)

describe('egress gateway actions', () => {
  it('creates a gateway on a running container and audits it', async () => {
    client.create.mockResolvedValue(gateway)

    await expect(createEgressGatewayAction({ name: ' Sweden VPN ', containerName: 'gluetun' })).resolves.toEqual({
      ok: true,
      data: gateway,
      requestId: 'request-1'
    })
    expect(requireFeature).toHaveBeenCalledWith('feature.egress-gateways')
    expect(client.create).toHaveBeenCalledWith({ name: 'Sweden VPN', containerName: 'gluetun' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        category: 'network',
        action: 'egress_gateway.create',
        resourceType: 'egress_gateway',
        resourceId: 'gw-1',
        resourceLabel: 'Sweden VPN',
        details: { containerName: 'gluetun' }
      })
    )
  })

  it('rejects a blank name before calling the orchestrator', async () => {
    const result = await createEgressGatewayAction({ name: '  ', containerName: 'gluetun' })
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(client.create).not.toHaveBeenCalled()
  })

  it('refuses non-administrators without calling the orchestrator', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new PublicActionError('Forbidden', { code: 'forbidden', status: 403 }))

    expect(await renameEgressGatewayAction('gw-1', 'Stockholm')).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(await listEgressGatewayCandidatesAction()).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(client.rename).not.toHaveBeenCalled()
    expect(client.candidates).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('renames, tests and deletes with an audit entry for each', async () => {
    client.rename.mockResolvedValue({ ...gateway, name: 'Stockholm' })
    client.test.mockResolvedValue({ exitIp: '185.65.134.1', country: 'SE', testedAt: '2026-12-13T10:05:00.000Z' })
    client.remove.mockResolvedValue(undefined)

    expect(await renameEgressGatewayAction('gw-1', 'Stockholm')).toMatchObject({ ok: true })
    expect(await testEgressGatewayAction('gw-1')).toMatchObject({
      ok: true,
      data: { exitIp: '185.65.134.1', country: 'SE' }
    })
    expect(await deleteEgressGatewayAction('gw-1')).toMatchObject({ ok: true })

    expect(client.rename).toHaveBeenCalledWith('gw-1', { name: 'Stockholm' })
    expect(auditedAction()).toEqual(['egress_gateway.rename', 'egress_gateway.test', 'egress_gateway.delete'])
    expect(vi.mocked(recordAuditEvent).mock.calls[1][0].details).toEqual({ exitIp: '185.65.134.1', country: 'SE' })
  })

  it('returns the devices that keep a gateway from being deleted', async () => {
    client.remove.mockRejectedValue(
      new OrchestratorRequestError('Set these devices to Direct first: Signal.', 409, 'request-1', {
        code: 'egress_gateway_in_use',
        devices: [{ id: 'app-1', name: 'Signal' }]
      })
    )

    expect(await deleteEgressGatewayAction('gw-1')).toMatchObject({
      ok: false,
      error: {
        code: 'conflict',
        message: 'Set these devices to Direct first: Signal.',
        devices: [{ id: 'app-1', name: 'Signal' }]
      }
    })
    expect(recordAuditEvent).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recordAuditEvent).mock.calls[0][0]).toMatchObject({
      action: 'egress_gateway.delete',
      resourceId: 'gw-1',
      details: { succeeded: false, failure: 'egress_gateway_in_use' }
    })
  })

  it('shows the reason when a name or container is taken or the exit IP check fails', async () => {
    client.create.mockRejectedValue(
      new OrchestratorRequestError('An egress gateway named Sweden VPN already exists.', 409, 'request-1', {
        code: 'conflict',
        fields: ['name']
      })
    )
    client.test.mockRejectedValue(
      new OrchestratorRequestError('The gateway could not reach the exit IP service.', 503, 'request-1', {
        code: 'unavailable',
        retryable: true
      })
    )

    expect(await createEgressGatewayAction({ name: 'Sweden VPN', containerName: 'gluetun' })).toMatchObject({
      ok: false,
      error: {
        code: 'conflict',
        message: 'An egress gateway named Sweden VPN already exists.',
        fieldErrors: { name: ['An egress gateway named Sweden VPN already exists.'] }
      }
    })
    expect(await testEgressGatewayAction('gw-1')).toMatchObject({
      ok: false,
      error: { message: 'The gateway could not reach the exit IP service.' }
    })
  })

  it('keeps unexplained orchestrator failures generic', async () => {
    client.rename.mockRejectedValue(
      new OrchestratorRequestError('SQLITE_BUSY: database is locked', 500, 'request-1', { code: 'internal' })
    )
    expect(await renameEgressGatewayAction('gw-1', 'Stockholm')).toMatchObject({
      ok: false,
      error: { message: 'Could not rename the egress gateway.' }
    })
  })

  it('tests only while the feature is on and rejects malformed gateway IDs', async () => {
    vi.mocked(requireFeature).mockRejectedValue(new PublicActionError('Feature unavailable.', { code: 'not_found' }))
    expect(await testEgressGatewayAction('gw-1')).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await deleteEgressGatewayAction('../gw')).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(client.test).not.toHaveBeenCalled()
    expect(client.remove).not.toHaveBeenCalled()
  })
})

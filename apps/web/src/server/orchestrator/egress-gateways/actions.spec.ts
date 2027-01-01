import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { requireFeature } from '../features'
import {
  attachEgressGatewayAction,
  createEgressGatewayAction,
  getEgressGatewayAttachPlanAction,
  rebuildEgressGatewayAction,
  rebuildEgressGatewaysAction,
  deleteEgressGatewayAction,
  listEgressGatewayCandidatesAction,
  testEgressGatewayAction,
  updateEgressGatewayAction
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
    update: vi.fn(),
    remove: vi.fn(),
    test: vi.fn(),
    attachPlan: vi.fn(),
    attach: vi.fn(),
    rebuild: vi.fn()
  }
}))

const client = vi.mocked(orchestratorEgressGatewaysClient)

const gateway: EgressGateway = {
  id: 'gw-1',
  name: 'Sweden VPN',
  sourceType: 'container',
  containerName: 'gluetun',
  containerId: 'c0ffee',
  composeService: null,
  composeNetworks: [],
  keepAttached: false,
  state: 'connected',
  stateReason: null,
  problem: null,
  egressNetworkName: 'rebroid-egress-gw1',
  gatewayIp: '172.30.0.2',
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
  it('refuses non-administrators without calling the orchestrator', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new PublicActionError('Forbidden', { code: 'forbidden', status: 403 }))

    expect(await updateEgressGatewayAction('gw-1', { name: 'Stockholm' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(await listEgressGatewayCandidatesAction()).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(client.update).not.toHaveBeenCalled()
    expect(client.candidates).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('renames, tests and deletes with an audit entry for each', async () => {
    client.update.mockResolvedValue({ ...gateway, name: 'Stockholm' })
    client.test.mockResolvedValue({ exitIp: '185.65.134.1', country: 'SE', testedAt: '2026-12-13T10:05:00.000Z' })
    client.remove.mockResolvedValue(undefined)

    expect(await updateEgressGatewayAction('gw-1', { name: ' Stockholm ' })).toMatchObject({ ok: true })
    expect(await testEgressGatewayAction('gw-1')).toMatchObject({
      ok: true,
      data: { exitIp: '185.65.134.1', country: 'SE' }
    })
    expect(await deleteEgressGatewayAction('gw-1')).toMatchObject({ ok: true })

    expect(client.update).toHaveBeenCalledWith('gw-1', { name: 'Stockholm' })
    expect(requireFeature).toHaveBeenCalledTimes(1)
    expect(auditedAction()).toEqual(['egress_gateway.update', 'egress_gateway.test', 'egress_gateway.delete'])
    expect(vi.mocked(recordAuditEvent).mock.calls[1][0].details).toEqual({ exitIp: '185.65.134.1', country: 'SE' })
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

  it('moves a gateway to another container only while the feature is on, and audits the move', async () => {
    client.update.mockResolvedValue({ ...gateway, containerName: 'wireguard' })

    expect(await updateEgressGatewayAction('gw-1', { containerName: 'wireguard' })).toMatchObject({ ok: true })
    expect(requireFeature).toHaveBeenCalledWith('feature.egress-gateways', 'api')
    expect(client.update).toHaveBeenCalledWith('gw-1', { containerName: 'wireguard' })
    expect(vi.mocked(recordAuditEvent).mock.calls[0][0]).toMatchObject({
      action: 'egress_gateway.update',
      details: { containerName: 'wireguard' }
    })

    expect(await updateEgressGatewayAction('gw-1', { containerName: '../etc' })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(await updateEgressGatewayAction('gw-1', {})).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(client.update).toHaveBeenCalledTimes(1)
  })

  it('turns Keep attached off without the feature and audits a failed change with what it asked for', async () => {
    client.update.mockResolvedValueOnce({ ...gateway, keepAttached: false })
    expect(await updateEgressGatewayAction('gw-1', { keepAttached: false })).toMatchObject({ ok: true })
    expect(requireFeature).not.toHaveBeenCalled()
    expect(vi.mocked(recordAuditEvent).mock.calls[0][0].details).toEqual({ keepAttached: false })

    client.update.mockRejectedValueOnce(
      new OrchestratorRequestError('Busy.', 409, 'request-1', { code: 'egress_gateway_busy' })
    )
    expect(await updateEgressGatewayAction('gw-1', { keepAttached: true })).toMatchObject({ ok: false })
    expect(vi.mocked(recordAuditEvent).mock.calls[1][0]).toMatchObject({
      action: 'egress_gateway.update',
      resourceId: 'gw-1',
      details: { keepAttached: true, succeeded: false, failure: 'egress_gateway_busy' }
    })
  })

  describe('attach and rebuild', () => {
    it('reads the attach plan only for administrators while the feature is on', async () => {
      const plan = {
        containerName: 'surfshark',
        containerFound: true,
        dependents: [{ id: 'tx', name: 'transmission', running: true }],
        egressNetworkName: 'rebroid-egress-gw1',
        networkProblem: null
      }
      // The orchestrator answers with more than the dialog shows; only what it shows reaches the browser.
      const answer = { ...plan, containerRunning: true, attached: false, routeConflict: true }
      client.attachPlan.mockResolvedValue(answer)
      expect(await getEgressGatewayAttachPlanAction('gw-1')).toEqual({ ok: true, data: plan, requestId: 'request-1' })
      expect(requireFeature).toHaveBeenCalledWith('feature.egress-gateways', 'api')

      vi.mocked(requireAdmin).mockRejectedValue(new PublicActionError('Forbidden', { code: 'forbidden', status: 403 }))
      expect(await getEgressGatewayAttachPlanAction('gw-1')).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      expect(await attachEgressGatewayAction('gw-1', {})).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      expect(await rebuildEgressGatewayAction('gw-1', {})).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      expect(client.attachPlan).toHaveBeenCalledTimes(1)
      expect(client.attach).not.toHaveBeenCalled()
      expect(client.rebuild).not.toHaveBeenCalled()
    })
  })
})

describe('bulk egress gateway actions', () => {
  it('answers restart-needed for one gateway and rebuilds the others', async () => {
    client.rebuild.mockImplementation(id =>
      id === 'gw-1'
        ? Promise.reject(
            new OrchestratorRequestError('Restart surfshark.', 409, 'request-1', {
              code: 'conflict',
              restartNeeded: true
            })
          )
        : Promise.resolve({ gateway, method: 'none', restarted: [], notRestarted: [] })
    )
    expect(await rebuildEgressGatewaysAction(['gw-1', 'gw-2'])).toMatchObject({
      ok: true,
      data: [
        { ok: true, data: { status: 'restart-needed' } },
        { ok: true, data: { status: 'done' } }
      ]
    })
    expect(client.rebuild.mock.calls).toEqual([
      ['gw-1', {}],
      ['gw-2', {}]
    ])
  })
})

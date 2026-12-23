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
  deleteEgressGatewaysAction,
  listEgressGatewayCandidatesAction,
  testEgressGatewayAction,
  testEgressGatewaysAction,
  updateEgressGatewayAction
} from './actions'
import { orchestratorEgressGatewaysClient } from './client'
import type { EgressGateway, UpdateEgressGatewayInput } from '@/shared/contracts/egress-gateways'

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
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { name: ['Enter a name of up to 64 characters.'] } }
    })
    expect(client.create).not.toHaveBeenCalled()
  })

  it('names the container field when its value is not a container name', async () => {
    const result = await createEgressGatewayAction({ name: 'VPN', containerName: '/gluetun' })
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(!result.ok && Object.keys(result.error.fieldErrors ?? {})).toEqual(['containerName'])
    expect(client.create).not.toHaveBeenCalled()
  })

  it('refuses a change of nothing and null for an optional setting', async () => {
    for (const request of [{}, { keepAttached: null }] as UpdateEgressGatewayInput[])
      expect(await updateEgressGatewayAction('gw-1', request)).toMatchObject({
        ok: false,
        error: { code: 'validation' }
      })
    expect(client.update).not.toHaveBeenCalled()
  })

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
    client.update.mockRejectedValue(
      new OrchestratorRequestError('SQLITE_BUSY: database is locked', 500, 'request-1', { code: 'internal' })
    )
    expect(await updateEgressGatewayAction('gw-1', { name: 'Stockholm' })).toMatchObject({
      ok: false,
      error: { message: 'Could not save the egress gateway.' }
    })
  })

  it('moves a gateway to another container only while the feature is on, and audits the move', async () => {
    client.update.mockResolvedValue({ ...gateway, containerName: 'wireguard' })

    expect(await updateEgressGatewayAction('gw-1', { containerName: 'wireguard' })).toMatchObject({ ok: true })
    expect(requireFeature).toHaveBeenCalledWith('feature.egress-gateways')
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

  it('turns Keep attached on only while the feature is on, and audits the change', async () => {
    client.update.mockResolvedValue({ ...gateway, keepAttached: true })

    expect(await updateEgressGatewayAction('gw-1', { keepAttached: true })).toMatchObject({ ok: true })
    expect(requireFeature).toHaveBeenCalledWith('feature.egress-gateways')
    expect(vi.mocked(requireAdmin)).toHaveBeenCalled()
    expect(vi.mocked(recordAuditEvent).mock.calls[0][0]).toMatchObject({
      action: 'egress_gateway.update',
      resourceId: 'gw-1',
      details: { keepAttached: true }
    })

    vi.mocked(requireFeature).mockRejectedValueOnce(
      new PublicActionError('Feature unavailable.', { code: 'not_found' })
    )
    expect(await updateEgressGatewayAction('gw-1', { name: 'Stockholm', keepAttached: true })).toMatchObject({
      ok: false,
      error: { code: 'not_found' }
    })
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

  it('tests only while the feature is on and rejects malformed gateway IDs', async () => {
    vi.mocked(requireFeature).mockRejectedValue(new PublicActionError('Feature unavailable.', { code: 'not_found' }))
    expect(await testEgressGatewayAction('gw-1')).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await deleteEgressGatewayAction('../gw')).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(client.test).not.toHaveBeenCalled()
    expect(client.remove).not.toHaveBeenCalled()
  })

  describe('attach and rebuild', () => {
    const attached = {
      gateway: { ...gateway, keepAttached: true },
      method: 'restart' as const,
      restarted: ['transmission', 'sonarr'],
      notRestarted: [{ name: 'radarr', reason: 'container is paused.' }]
    }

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
      expect(requireFeature).toHaveBeenCalledWith('feature.egress-gateways')

      vi.mocked(requireAdmin).mockRejectedValue(new PublicActionError('Forbidden', { code: 'forbidden', status: 403 }))
      expect(await getEgressGatewayAttachPlanAction('gw-1')).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      expect(await attachEgressGatewayAction('gw-1', {})).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      expect(await rebuildEgressGatewayAction('gw-1', {})).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      expect(client.attachPlan).toHaveBeenCalledTimes(1)
      expect(client.attach).not.toHaveBeenCalled()
      expect(client.rebuild).not.toHaveBeenCalled()
    })

    it('attaches and audits what Rebroid did, including the containers it restarted', async () => {
      client.attach.mockResolvedValue(attached)

      expect(await attachEgressGatewayAction('gw-1', { keepAttached: true, restart: true })).toMatchObject({
        ok: true,
        data: { status: 'done', result: attached }
      })
      expect(client.attach).toHaveBeenCalledWith('gw-1', { keepAttached: true, restart: true })
      expect(vi.mocked(recordAuditEvent).mock.calls[0][0]).toMatchObject({
        action: 'egress_gateway.attach',
        resourceId: 'gw-1',
        details: {
          keepAttached: true,
          restart: true,
          method: 'restart',
          restarted: ['transmission', 'sonarr'],
          notRestarted: ['radarr']
        }
      })
    })

    it('turns a refusal that only a restart can get past into an outcome to offer', async () => {
      client.attach.mockRejectedValue(
        new OrchestratorRequestError(
          'Rebroid could not attach surfshark without a restart: nested routes. Attach with a restart instead.',
          409,
          'request-1',
          { code: 'conflict', restartNeeded: true }
        )
      )
      client.rebuild.mockRejectedValue(
        new OrchestratorRequestError('Rebuild again and let Rebroid restart surfshark.', 409, 'request-1', {
          code: 'conflict',
          restartNeeded: true
        })
      )

      // The refusal quotes Docker, so only the outcome reaches the browser.
      expect(await attachEgressGatewayAction('gw-1')).toEqual({
        ok: true,
        data: { status: 'restart-needed' },
        requestId: 'request-1'
      })
      expect(await rebuildEgressGatewayAction('gw-1', {})).toMatchObject({
        ok: true,
        data: { status: 'restart-needed' }
      })
      expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.details)).toEqual([
        { succeeded: false, failure: 'restart_needed' },
        { succeeded: false, failure: 'restart_needed' }
      ])
    })

    it('passes the reason through when Docker failed and rejects malformed input', async () => {
      client.rebuild.mockRejectedValue(
        new OrchestratorRequestError('Could not rebuild Surfshark: no such network.', 503, 'request-1', {
          code: 'unavailable'
        })
      )
      expect(await rebuildEgressGatewayAction('gw-1', { allowRestart: true })).toMatchObject({
        ok: false,
        error: { code: 'upstream_unavailable', message: 'Could not rebuild Surfshark: no such network.' }
      })
      expect(client.rebuild).toHaveBeenCalledWith('gw-1', { allowRestart: true })
      expect(
        await attachEgressGatewayAction('gw-1', { restart: 'yes' } as unknown as { restart: boolean })
      ).toMatchObject({ ok: false, error: { code: 'validation' } })
      expect(await attachEgressGatewayAction('../gw')).toMatchObject({ ok: false, error: { code: 'validation' } })
    })
  })
})

describe('bulk egress gateway actions', () => {
  it.each([
    ['delete', 1],
    ['rebuild', 1],
    ['test', 3]
  ] as const)('%s runs %i of three gateways at once and audits each', async (kind, limit) => {
    let running = 0
    let most = 0
    const work = async () => {
      running += 1
      most = Math.max(most, running)
      await new Promise(resolve => setTimeout(resolve, 1))
      running -= 1
    }
    client.remove.mockImplementation(work)
    client.test.mockImplementation(async () => {
      await work()
      return { exitIp: '185.65.134.1', country: 'SE', testedAt: '2026-12-13T10:00:00.000Z' }
    })
    client.rebuild.mockImplementation(async () => {
      await work()
      return { gateway, method: 'none', restarted: [], notRestarted: [] }
    })
    const actions = {
      delete: deleteEgressGatewaysAction,
      rebuild: rebuildEgressGatewaysAction,
      test: testEgressGatewaysAction
    }

    expect(await actions[kind](['gw-1', 'gw-2', 'gw-3'])).toMatchObject({
      ok: true,
      data: [{ ok: true }, { ok: true }, { ok: true }]
    })
    expect(most).toBe(limit)
    expect(auditedAction()).toEqual(Array.from({ length: 3 }, () => `egress_gateway.${kind}`))
  })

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

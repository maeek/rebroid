import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'
import {
  checkExternalTcpEndpoint,
  listExternalUsbCandidates,
  loadExternalDeviceInventory,
  operateExternalDevice,
  pairExternalWirelessDevice,
  registerExternalDevice
} from './operations'

const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  requireFeature: vi.fn(),
  owner: vi.fn(),
  audit: vi.fn(),
  enqueue: vi.fn(),
  dequeue: vi.fn(),
  viewer: vi.fn(),
  viewerTool: vi.fn(),
  client: {
    list: vi.fn(),
    availability: vi.fn(),
    candidates: vi.fn(),
    pairWireless: vi.fn(),
    checkTcp: vi.fn(),
    register: vi.fn(),
    get: vi.fn(),
    command: vi.fn(),
    instructions: vi.fn(),
    verify: vi.fn(),
    remember: vi.fn(),
    forgetTrust: vi.fn(),
    setUnattendedConnect: vi.fn(),
    forget: vi.fn()
  }
}))
vi.mock('../current-user', () => ({ getCurrentUserContext: mocks.user }))
vi.mock('../features', () => ({ requireFeature: mocks.requireFeature }))
vi.mock('./client', () => ({ externalDeviceClient: mocks.client }))
vi.mock('./viewer', () => ({ loadExternalViewer: mocks.viewer, runExternalViewerTool: mocks.viewerTool }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: mocks.owner } }))
vi.mock('@/server/audit/application-event', () => ({ recordApplicationAudit: mocks.audit }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request') }))
vi.mock('@/server/persistence/web-maintenance-repository', () => ({
  enqueueWebMaintenance: mocks.enqueue,
  deleteWebMaintenance: mocks.dequeue
}))

const id = '6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11'
const attachmentId = '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d'
const device = { id, ownerUserId: 'owner', remembered: true, unattendedConnect: false }
const enroll = { 'devices:enroll-external': true }
const use = { 'devices:use-external': true }

const signIn = (permissions: Record<string, boolean>, isPlatformAdmin = false) =>
  mocks.user.mockResolvedValue({ ownerUserId: 'operator', isPlatformAdmin, permissions })
const operate = (input: unknown, deviceId = id) => operateExternalDevice(deviceId, () => Promise.resolve(input))
const brokerError = (status: number, code?: string, message = 'Broker said no.') =>
  new OrchestratorRequestError(message, status, 'request', code ? { code } : undefined)
const rejection = async (promise: Promise<unknown>) => {
  const error: unknown = await promise.catch((caught: unknown) => caught)
  if (!(error instanceof PublicActionError)) throw new Error(`Expected a public error, got ${String(error)}`)
  return { message: error.message, code: error.code, status: error.status }
}

beforeEach(() => {
  signIn({ ...enroll, ...use })
  for (const request of Object.values(mocks.client)) request.mockResolvedValue(device)
  mocks.owner.mockResolvedValue({
    disabled: false,
    passwordChangeRequired: false,
    effectivePermissions: use,
    effectiveQuotas: { maxOpenApps: 2, maxSessionSeconds: null }
  })
  mocks.enqueue.mockReturnValue(true)
})

describe('inventory and enrollment', () => {
  it('loads the inventory with the actor capabilities and checks the feature for API callers', async () => {
    mocks.client.list.mockResolvedValue([device])
    mocks.client.availability.mockResolvedValue({ available: true })

    await expect(loadExternalDeviceInventory('api')).resolves.toMatchObject({
      devices: [device],
      canEnroll: true,
      canConnect: true,
      administrator: false,
      userId: 'operator'
    })
    expect(mocks.requireFeature).toHaveBeenCalledWith('feature.external-devices', 'api')
  })

  it('hides an empty inventory from accounts without external device access', async () => {
    signIn({})
    mocks.client.list.mockResolvedValue([])
    await expect(rejection(loadExternalDeviceInventory())).resolves.toMatchObject({ status: 403 })
    expect(mocks.requireFeature).not.toHaveBeenCalled()
  })

  it('limits USB candidates to administrators who can enroll', async () => {
    await expect(rejection(listExternalUsbCandidates())).resolves.toMatchObject({ code: 'forbidden' })
    signIn(enroll, true)
    await expect(listExternalUsbCandidates()).resolves.toBe(device)
  })

  it('explains wireless pairing against services without pairing support', async () => {
    mocks.client.pairWireless.mockRejectedValue(brokerError(404))
    const input = { method: 'code', endpoint: '192.168.1.20:37000', password: '123456' }
    const failure = await rejection(pairExternalWirelessDevice(() => Promise.resolve(input)))
    expect(failure).toMatchObject({ code: 'upstream_unavailable', status: 503 })
    expect(failure.message).toContain('do not support wireless pairing')

    mocks.client.pairWireless.mockRejectedValue(brokerError(409, 'external_adb_attempt_conflict'))
    await expect(rejection(pairExternalWirelessDevice(() => Promise.resolve(input)))).resolves.toMatchObject({
      code: 'conflict'
    })
  })

  it('rejects invalid TCP endpoints and wireless pairing details', async () => {
    await expect(
      rejection(checkExternalTcpEndpoint(() => Promise.resolve({ endpoint: 'not an endpoint' })))
    ).resolves.toMatchObject({ code: 'validation', message: 'Enter an approved IPv4 address and TCP port.' })
    await expect(rejection(pairExternalWirelessDevice(() => Promise.resolve({})))).resolves.toMatchObject({
      code: 'validation',
      message: 'Check the Android pairing details.'
    })
  })

  it('sends names and addresses without the spaces around them', async () => {
    const endpoint = '192.168.1.20:5555'
    await registerExternalDevice(() =>
      Promise.resolve({ name: ' Pixel ', transport: 'tcp', endpoint: ` ${endpoint} ` })
    )
    expect(mocks.client.register).toHaveBeenCalledWith({ name: 'Pixel', transport: 'tcp', endpoint }, expect.anything())
    await checkExternalTcpEndpoint(() => Promise.resolve({ endpoint: ` ${endpoint} ` }))
    expect(mocks.client.checkTcp).toHaveBeenCalledWith(endpoint, expect.anything())
    await operate({ action: 'connect', endpoint: ` ${endpoint} ` })
    expect(mocks.client.command).toHaveBeenCalledWith(
      id,
      'connect',
      expect.anything(),
      { maxOpenApps: 2, maxSessionSeconds: null },
      endpoint
    )
  })

  it('registers TCP devices with an audit record and keeps USB registration for administrators', async () => {
    const tcp = { name: 'Pixel', transport: 'tcp', endpoint: '192.168.1.20:5555' }
    await expect(registerExternalDevice(() => Promise.resolve(tcp))).resolves.toBe(device)
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.register', device)

    const usb = { name: 'Pixel', transport: 'usb', candidateId: attachmentId }
    await expect(rejection(registerExternalDevice(() => Promise.resolve(usb)))).resolves.toMatchObject({
      code: 'forbidden'
    })
    await expect(rejection(registerExternalDevice(() => Promise.resolve({ name: 'x' })))).resolves.toMatchObject({
      code: 'validation'
    })
  })
})

describe('device operations', () => {
  it('rejects unknown actions and malformed device ids', async () => {
    await expect(rejection(operate({ action: 'explode' }))).resolves.toMatchObject({ code: 'validation' })
    await expect(rejection(operate({ action: 'refresh' }, 'device'))).resolves.toMatchObject({ code: 'validation' })
    for (const input of [
      { action: 'refresh', attachmentId },
      { action: 'verify', proof: 'physical' },
      { action: 'instructions', attemptId: attachmentId, proof: 'physical' },
      { action: 'viewer', attachmentId, grants: ['control'] },
      { action: 'connect', endpoint: 'phone' }
    ])
      await expect(rejection(operate(input))).resolves.toMatchObject({ code: 'validation' })
  })

  it('opens the viewer and runs viewer tools on the attachment', async () => {
    mocks.viewer.mockResolvedValue({ url: 'viewer' })
    mocks.viewerTool.mockResolvedValue({ ok: true })

    await expect(operate({ action: 'viewer', attachmentId, display: 'second', desktopMode: true })).resolves.toEqual({
      url: 'viewer'
    })
    expect(mocks.viewer).toHaveBeenCalledWith(id, attachmentId, 'second', true)
    await expect(operate({ action: 'logcat', attachmentId })).resolves.toEqual({ ok: true })
    expect(mocks.viewerTool).toHaveBeenCalledWith(id, attachmentId, 'logcat')
  })

  it('requires enrollment to read instructions and records verification', async () => {
    const attemptId = attachmentId
    await expect(operate({ action: 'instructions', attemptId })).resolves.toBe(device)
    await expect(operate({ action: 'verify', attemptId, proof: 'phone_code', code: '123456' })).resolves.toBe(device)
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.verify', device, {
      proof: 'phone_code'
    })

    signIn(use)
    await expect(rejection(operate({ action: 'instructions', attemptId }))).resolves.toMatchObject({
      code: 'forbidden'
    })
    await expect(rejection(operate({ action: 'verify', attemptId, proof: 'phone_code' }))).resolves.toMatchObject({
      code: 'forbidden'
    })
  })

  it('needs use permission to remember a device for unattended connection', async () => {
    await expect(operate({ action: 'remember', attachmentId, unattendedConnect: true })).resolves.toBe(device)
    expect(mocks.client.remember).toHaveBeenCalledWith(id, attachmentId, true, expect.anything())
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.remember', device, {
      remembered: true,
      unattendedConnect: false
    })

    signIn(enroll)
    await expect(
      rejection(operate({ action: 'remember', attachmentId, unattendedConnect: true }))
    ).resolves.toMatchObject({ code: 'forbidden' })
    await expect(operate({ action: 'remember', attachmentId })).resolves.toBe(device)
  })

  it('audits trust and unattended connection changes', async () => {
    await expect(operate({ action: 'forget-trust' })).resolves.toBe(device)
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.forget-trust', device)
    await expect(operate({ action: 'unattended-connect', enabled: true })).resolves.toBe(device)
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.unattended-connect', device, {
      enabled: false
    })

    signIn({})
    await expect(rejection(operate({ action: 'forget-trust' }))).resolves.toMatchObject({ code: 'forbidden' })
    await expect(rejection(operate({ action: 'unattended-connect', enabled: true }))).resolves.toMatchObject({
      code: 'forbidden'
    })
  })

  it('tracks deletion and drops the tracking job when the broker refuses', async () => {
    await expect(operate({ action: 'forget' })).resolves.toBe(device)
    expect(mocks.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'external-device-deletion', applicationId: id, requestId: 'request' }),
      expect.any(Number)
    )
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.forget', device)

    mocks.client.forget.mockRejectedValue(brokerError(403))
    await expect(operate({ action: 'forget' })).rejects.toBeInstanceOf(OrchestratorRequestError)
    expect(mocks.dequeue).toHaveBeenCalledOnce()
  })

  it('connects with the owner quotas and refuses owners who lost access', async () => {
    await expect(operate({ action: 'connect' })).resolves.toBe(device)
    expect(mocks.client.command).toHaveBeenCalledWith(
      id,
      'connect',
      expect.anything(),
      { maxOpenApps: 2, maxSessionSeconds: null },
      undefined
    )
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.connect', device)

    mocks.owner.mockResolvedValue({ disabled: true, effectivePermissions: use })
    await expect(rejection(operate({ action: 'connect' }))).resolves.toMatchObject({ code: 'forbidden' })

    signIn(use)
    await expect(rejection(operate({ action: 'connect', endpoint: '192.168.1.20:5555' }))).resolves.toMatchObject({
      code: 'forbidden'
    })
  })

  it('refreshes without an audit record and audits disconnects', async () => {
    await expect(operate({ action: 'refresh' })).resolves.toBe(device)
    expect(mocks.audit).not.toHaveBeenCalled()
    await expect(operate({ action: 'disconnect' })).resolves.toBe(device)
    expect(mocks.audit).toHaveBeenCalledWith('operator', 'application.external.disconnect', device)

    signIn({})
    await expect(rejection(operate({ action: 'refresh' }))).resolves.toMatchObject({ code: 'forbidden' })
  })
})

describe('broker failures', () => {
  const refreshFailure = (error: unknown) => {
    mocks.client.command.mockRejectedValue(error)
    return operate({ action: 'refresh' })
  }

  it.each([
    [brokerError(409, 'open_app_quota_exceeded'), 'conflict', 409, 'Open device limit reached'],
    [brokerError(400, 'external_adb_endpoint_forbidden'), 'external_endpoint_not_allowed', 400, 'must allow'],
    [brokerError(403, 'external_device_trust_disabled'), 'forbidden', 403, 'turned off remembered devices'],
    [brokerError(404), 'not_found', 404, 'External device not found.'],
    [brokerError(503), 'upstream_unavailable', 503, 'External ADB is unavailable'],
    [brokerError(409, 'external_adb_attempt_conflict'), 'conflict', 409, 'Check the current device connection']
  ])('words %s for operators', async (error, code, status, message) => {
    const failure = await rejection(refreshFailure(error))
    expect(failure).toMatchObject({ code, status })
    expect(failure.message).toContain(message)
    expect(failure.message).not.toContain('Broker said no.')
  })

  it('rethrows failures it cannot word', async () => {
    const unknown = brokerError(500, 'internal')
    await expect(refreshFailure(unknown)).rejects.toBe(unknown)
    const unexpected = new Error('socket closed')
    await expect(refreshFailure(unexpected)).rejects.toBe(unexpected)
  })
})

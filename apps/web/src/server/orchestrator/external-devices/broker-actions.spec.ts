import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { forgetRememberedExternalDevicesAction, readExternalTcpPolicyAction } from './broker-actions'
import { externalDeviceClient } from './client'
import type { ExternalDevice } from '@/shared/contracts/external-device'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: vi.fn(() => Promise.resolve('request-1')) }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/audit/application-event', () => ({ recordApplicationAudit: vi.fn() }))
vi.mock('./client', () => ({
  externalDeviceClient: { forgetRememberedDevices: vi.fn(), tcpPolicy: vi.fn() }
}))

const firstId = '3f1c3a52-8f0e-4c1d-9a49-2f7d2b0c6a11'
const secondId = '7a0d9a3e-5b7c-4d3e-8e2f-1c9b6a4d2e10'
const device = (id: string, ownerUserId: string): ExternalDevice => ({
  kind: 'external',
  id,
  name: `Phone ${ownerUserId}`,
  ownerUserId,
  transport: 'tcp',
  connection: { state: 'disconnected', failure: null, attemptId: null, attachmentId: null, observedAt: null },
  createdAt: '2026-12-01T10:00:00.000Z',
  remembered: false,
  rememberedUntil: null,
  unattendedConnect: false
})

beforeEach(() => {
  vi.mocked(requireAdmin)
    .mockReset()
    .mockResolvedValue({ id: 'admin-1' } as Awaited<ReturnType<typeof requireAdmin>>)
  vi.mocked(externalDeviceClient.forgetRememberedDevices).mockReset()
  vi.mocked(recordApplicationAudit).mockReset()
})

describe('forgetRememberedExternalDevicesAction', () => {
  it('forgets devices of any owner as the administrator and audits each one', async () => {
    vi.mocked(externalDeviceClient.forgetRememberedDevices).mockResolvedValue([device(firstId, 'alice')])

    const result = await forgetRememberedExternalDevicesAction({ ids: [firstId, secondId] })

    expect(result).toMatchObject({ ok: true, data: [firstId] })
    expect(requireAdmin).toHaveBeenCalledWith('api')
    expect(externalDeviceClient.forgetRememberedDevices).toHaveBeenCalledWith([firstId, secondId], 'admin-1')
    expect(recordApplicationAudit).toHaveBeenCalledTimes(1)
    expect(recordApplicationAudit).toHaveBeenCalledWith(
      'admin-1',
      'application.external.forget-trust',
      expect.objectContaining({ id: firstId }),
      { ownerUserId: 'alice' }
    )
  })

  it('rejects invalid selections without calling the orchestrator', async () => {
    for (const input of [{ ids: [] }, { ids: ['not-a-uuid'] }, { ids: [firstId], extra: true }, null]) {
      const result = await forgetRememberedExternalDevicesAction(input)
      expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    }
    expect(externalDeviceClient.forgetRememberedDevices).not.toHaveBeenCalled()
  })

  it('refuses accounts that are not platform administrators', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(
      new PublicActionError('Administrator required.', { code: 'forbidden', status: 403 })
    )
    const result = await forgetRememberedExternalDevicesAction({ ids: [firstId] })
    expect(result).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(externalDeviceClient.forgetRememberedDevices).not.toHaveBeenCalled()

    await expect(readExternalTcpPolicyAction()).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(externalDeviceClient.tcpPolicy).not.toHaveBeenCalled()
  })
})

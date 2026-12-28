import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { passwordMinimumLengthError } from '@/shared/model/settings/password-minimum-length'
import { saveWebSettings } from '../store'
import { savePasswordPolicyAction } from './save-password-policy-action'
import type { WebSettingsResponse } from '@/shared/contracts/ui-settings'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request-id' }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../store', () => ({ saveWebSettings: vi.fn() }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin', name: 'Operator' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(saveWebSettings).mockResolvedValue({
    passwordMinimumLength: 12,
    removeDataOnDelete: true
  } as WebSettingsResponse)
})

it.each([
  ['a negative length', { passwordMinimumLength: -1 }],
  ['a length above the limit', { passwordMinimumLength: 129 }],
  ['a fraction', { passwordMinimumLength: 8.5 }],
  ['a numeric string', { passwordMinimumLength: '8' }],
  ['another web setting', { passwordMinimumLength: 8, removeDataOnDelete: false }],
  ['no policy', null]
])('rejects %s before authorizing or saving', async (_, input) => {
  const result = await savePasswordPolicyAction(input as { passwordMinimumLength: number })
  expect(result).toMatchObject({ ok: false, error: { code: 'validation', message: passwordMinimumLengthError } })
  expect(requireAdmin).not.toHaveBeenCalled()
  expect(saveWebSettings).not.toHaveBeenCalled()
  expect(recordAuditEvent).not.toHaveBeenCalled()
})

it('saves only the password minimum length and returns only that setting', async () => {
  await expect(savePasswordPolicyAction({ passwordMinimumLength: 12 })).resolves.toEqual({
    ok: true,
    requestId: 'request-id',
    data: { passwordMinimumLength: 12 }
  })
  expect(saveWebSettings).toHaveBeenCalledExactlyOnceWith({ passwordMinimumLength: 12 })
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ actorUserId: 'admin', details: { passwordMinimumLength: 12 } })
  )
})

it('still requires an administrator for valid input', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }))
  await expect(savePasswordPolicyAction({ passwordMinimumLength: 12 })).resolves.toMatchObject({
    ok: false,
    error: { code: 'forbidden' }
  })
  expect(saveWebSettings).not.toHaveBeenCalled()
})

import { beforeEach, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { updateAccountPolicy } from '@/server/persistence/account-policy-repository'
import { saveWebSettings } from '@/server/web-settings/store'
import { defaultAccountPolicy, type StoredAccountPolicy } from '@/shared/model/settings/account-policy'
import { restoreAccountPolicyDefaultsAction, saveAccountPolicyAction } from './account-policy-actions'
import type { WebSettings } from '@/server/web-settings/types'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request-id' }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/auth/user-store', () => ({ readUsersFile: async () => ({ users: [], groups: [{ id: 'users' }] }) }))
vi.mock('@/server/persistence/account-policy-repository', () => ({ updateAccountPolicy: vi.fn() }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({ revokeAllAccountSessions: vi.fn() }))
vi.mock('@/server/users/viewer-revocation-job', () => ({}))
vi.mock('@/server/web-settings/store', () => ({ saveWebSettings: vi.fn() }))

const policy = { ...defaultAccountPolicy, defaultGroupIds: ['users'], passwordMinimumLength: 12 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin', name: 'Operator' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(updateAccountPolicy).mockImplementation(
    update => update({ ...defaultAccountPolicy, mfaRequiredSince: null }) as StoredAccountPolicy
  )
  vi.mocked(saveWebSettings).mockImplementation(
    async patch => ({ passwordMinimumLength: 8, defaultLocale: 'en', ...patch }) as WebSettings
  )
})

it('saves the default language with the rest of the policy', async () => {
  const result = await saveAccountPolicyAction({ ...policy, defaultLocale: 'pl' })
  expect(result).toMatchObject({ ok: true, data: { defaultLocale: 'pl', passwordMinimumLength: 12 } })
  expect(saveWebSettings).toHaveBeenCalledExactlyOnceWith({ passwordMinimumLength: 12, defaultLocale: 'pl' })
})

it('rejects an unsupported default language without saving anything', async () => {
  const result = await saveAccountPolicyAction({ ...policy, defaultLocale: 'de' as 'en' })
  expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(updateAccountPolicy).not.toHaveBeenCalled()
  expect(saveWebSettings).not.toHaveBeenCalled()
})

it('restores English as the default language', async () => {
  const result = await restoreAccountPolicyDefaultsAction()
  expect(result).toMatchObject({ ok: true, data: { defaultLocale: 'en' } })
  expect(saveWebSettings).toHaveBeenCalledWith(expect.objectContaining({ defaultLocale: 'en' }))
})

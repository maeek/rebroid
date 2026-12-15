import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { saveWebSettings } from '../store'
import { saveDefaultLocaleAction } from './save-default-locale-action'
import type { WebSettings } from '../types'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request-id' }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../store', () => ({ saveWebSettings: vi.fn() }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin', name: 'Operator' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
  vi.mocked(saveWebSettings).mockResolvedValue({ defaultLocale: 'pl', removeDataOnDelete: true } as WebSettings)
})

it.each([
  ['an unsupported language', { defaultLocale: 'de' }],
  ['a regional tag', { defaultLocale: 'pl-PL' }],
  ['another web setting', { defaultLocale: 'pl', removeDataOnDelete: false }],
  ['no input', null]
])('rejects %s before authorizing or saving', async (_, input) => {
  const result = await saveDefaultLocaleAction(input as { defaultLocale: 'pl' })
  expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(requireAdmin).not.toHaveBeenCalled()
  expect(saveWebSettings).not.toHaveBeenCalled()
})

it('saves only the default language and returns only that setting', async () => {
  await expect(saveDefaultLocaleAction({ defaultLocale: 'pl' })).resolves.toEqual({
    ok: true,
    requestId: 'request-id',
    data: { defaultLocale: 'pl' }
  })
  expect(saveWebSettings).toHaveBeenCalledExactlyOnceWith({ defaultLocale: 'pl' })
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ actorUserId: 'admin', details: { defaultLocale: 'pl' } })
  )
})

it('requires an administrator', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }))
  await expect(saveDefaultLocaleAction({ defaultLocale: 'pl' })).resolves.toMatchObject({
    ok: false,
    error: { code: 'forbidden' }
  })
  expect(saveWebSettings).not.toHaveBeenCalled()
})

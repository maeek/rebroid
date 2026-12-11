import { beforeEach, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireApkUploader } from './apk-route-auth'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))

type UserContext = Awaited<ReturnType<typeof getCurrentUserContext>>
const currentUser = vi.mocked(getCurrentUserContext)

beforeEach(() => currentUser.mockReset())

it('resolves the session in API mode and requires the upload permission', async () => {
  currentUser.mockResolvedValue({
    ownerUserId: 'owner',
    permissions: { 'applications:upload-apk': true }
  } as unknown as UserContext)
  await expect(requireApkUploader()).resolves.toMatchObject({ ownerUserId: 'owner' })
  expect(currentUser).toHaveBeenCalledWith('api')

  currentUser.mockResolvedValue({ ownerUserId: 'owner', permissions: {} } as unknown as UserContext)
  await expect(requireApkUploader()).rejects.toMatchObject({ code: 'forbidden', status: 403 })
})

it('keeps the original failure instead of reporting every error as a missing session', async () => {
  const unavailable = new Error('database is locked')
  currentUser.mockRejectedValueOnce(unavailable)
  await expect(requireApkUploader()).rejects.toBe(unavailable)

  const signedOut = new PublicActionError('Sign in to continue.', { code: 'unauthenticated', status: 401 })
  currentUser.mockRejectedValueOnce(signedOut)
  await expect(requireApkUploader()).rejects.toBe(signedOut)
})

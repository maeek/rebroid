import { expect, it, vi } from 'vitest'
import { getCurrentUserContext, withOperationActor } from './current-user'

vi.mock('@/server/auth/authorization', () => ({
  getCurrentUser: async () => ({
    id: 'owner',
    isPlatformAdmin: true,
    effectivePermissions: {},
    effectiveQuotas: { maxOpenApps: null }
  })
}))

it('tells a request with an API token from the same account in a browser', async () => {
  const browser = await getCurrentUserContext()
  expect(browser).not.toHaveProperty('tokenId')
  const actor = { ...browser, tokenId: 'token' }
  await expect(withOperationActor(actor, () => getCurrentUserContext())).resolves.toHaveProperty('tokenId', 'token')
})

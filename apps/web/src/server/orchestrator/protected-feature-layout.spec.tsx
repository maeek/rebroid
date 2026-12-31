import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProtectedLayout from '@/app/(protected)/layout'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import { requiredPasswordChangePath } from '@/shared/model/auth-return-path'
import { loadFeatureFlags } from './features'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

vi.mock('next/headers', () => ({ headers: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
  usePathname: () => '/machines',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('next/server', () => ({ connection: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getAuthenticatedUser: vi.fn() }))
vi.mock('./features', () => ({ loadFeatureFlags: vi.fn() }))

const account = {
  id: 'operator',
  sessionVersion: 1,
  passwordChangeRequired: false,
  effectivePermissions: {}
} as PublicUser

describe('protected layout feature reads', () => {
  beforeEach(() => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(account)
    vi.mocked(headers).mockResolvedValue(new Headers({ 'x-pathname': '/machines' }))
    vi.mocked(loadFeatureFlags).mockResolvedValue(null)
    vi.mocked(redirect).mockImplementation(path => {
      throw new Error(path)
    })
  })

  it('skips feature reads when the request redirects to sign-in or password change', async () => {
    vi.mocked(getAuthenticatedUser).mockRejectedValueOnce(new Error('/login'))
    await expect(ProtectedLayout({ children: null })).rejects.toThrow('/login')

    vi.mocked(getAuthenticatedUser).mockResolvedValueOnce({ passwordChangeRequired: true } as PublicUser)
    await expect(ProtectedLayout({ children: null })).rejects.toThrow(requiredPasswordChangePath)

    expect(loadFeatureFlags).not.toHaveBeenCalled()
  })

  it('renders flags that arrive in time with the first paint instead of streaming them', async () => {
    const manifest = { features: [] } as unknown as FeatureFlagManifest
    vi.mocked(loadFeatureFlags).mockResolvedValue(manifest)
    const result = await ProtectedLayout({ children: null })
    expect(result.props).toMatchObject({ manifest, pendingManifest: undefined })
  })
})

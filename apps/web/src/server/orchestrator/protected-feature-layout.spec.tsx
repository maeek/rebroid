import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProtectedLayout from '@/app/(protected)/layout'
import { getAuthenticatedUser } from '@/server/auth/authorization'
import {
  backupSetupPath,
  requiredPasswordChangePath,
  settingsSetupPath,
  usageSetupPath
} from '@/shared/model/auth-return-path'
import { LiveEventsProvider } from '@/shared/model/live/live-events-provider'
import { withIntl } from '@/test/intl-provider'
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

  it('waits for the request and authentication before reading features', async () => {
    const request = Promise.withResolvers<void>()
    const authentication = Promise.withResolvers<PublicUser>()
    vi.mocked(connection).mockReturnValue(request.promise)
    vi.mocked(getAuthenticatedUser).mockReturnValue(authentication.promise)
    const render = ProtectedLayout({ children: null })

    expect(loadFeatureFlags).not.toHaveBeenCalled()
    request.resolve()
    await request.promise
    expect(loadFeatureFlags).not.toHaveBeenCalled()

    authentication.resolve(account)
    await render

    expect(loadFeatureFlags).toHaveBeenCalledTimes(1)
  })

  it('skips feature reads when the request redirects to sign-in or password change', async () => {
    vi.mocked(getAuthenticatedUser).mockRejectedValueOnce(new Error('/login'))
    await expect(ProtectedLayout({ children: null })).rejects.toThrow('/login')

    vi.mocked(getAuthenticatedUser).mockResolvedValueOnce({ passwordChangeRequired: true } as PublicUser)
    await expect(ProtectedLayout({ children: null })).rejects.toThrow(requiredPasswordChangePath)

    expect(loadFeatureFlags).not.toHaveBeenCalled()
  })

  it('renders authenticated content while the manifest request remains pending', async () => {
    const manifest = Promise.withResolvers<FeatureFlagManifest | null>()
    vi.mocked(loadFeatureFlags).mockReturnValue(manifest.promise)
    const result = await ProtectedLayout({ children: <h1>Preferences</h1> })
    const EnglishIntl = withIntl('en')
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <EnglishIntl>{result}</EnglishIntl>
      </QueryClientProvider>
    )
    expect(markup).toContain('<h1>Preferences</h1>')
    manifest.resolve(null)
  })

  it('renders flags that arrive in time with the first paint instead of streaming them', async () => {
    const manifest = { features: [] } as unknown as FeatureFlagManifest
    vi.mocked(loadFeatureFlags).mockResolvedValue(manifest)
    const result = await ProtectedLayout({ children: null })
    expect(result.props).toMatchObject({ manifest, pendingManifest: undefined })
  })

  it.each([
    ['a page of the console', '/machines', account, true],
    ['the required password change', requiredPasswordChangePath, { ...account, passwordChangeRequired: true }, false],
    ['the backup step', backupSetupPath, account, false],
    ['the choice of features', usageSetupPath, account, false],
    ['the settings step', settingsSetupPath, account, false]
  ])('opens the live stream for %s: %#', async (_, pathname, user, enabled) => {
    vi.mocked(headers).mockResolvedValue(new Headers({ 'x-pathname': pathname }))
    vi.mocked(getAuthenticatedUser).mockResolvedValue(user)
    vi.mocked(redirect).mockImplementation(() => undefined as never)
    const { children } = (await ProtectedLayout({ children: null })).props as { children: ReactElement }
    expect(children).toMatchObject({ type: LiveEventsProvider, props: { enabled } })
  })
})

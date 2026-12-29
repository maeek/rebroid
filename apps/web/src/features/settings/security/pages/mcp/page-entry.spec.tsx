import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { previewFeature } from '@/shared/testing/preview-features'
import McpPageEntry from './page-entry'

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not-found')
  }
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn(), requireFeature: vi.fn() }))
vi.mock('@/server/persistence/account-policy-repository', () => ({
  readAccountPolicy: () => ({ apiTokenMaxExpiryDays: 90 })
}))
vi.mock('./page-client', () => ({ McpPageClient: () => null }))

const signIn = (isPlatformAdmin: boolean, permissions: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    isPlatformAdmin,
    effectivePermissions: Object.fromEntries(permissions.map(id => [id, true]))
  } as never)
const needed = ['api-tokens:manage', 'automations:run']

describe('who opens the MCP page', () => {
  beforeEach(() => {
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [previewFeature('feature.mcp', 'automations')] } as never)
  })

  it('is an account that may have a token and run steps, while the server is on', async () => {
    signIn(false, needed)
    const page = await McpPageEntry()
    expect(requireFeature).toHaveBeenCalledWith('feature.mcp')
    expect(page.props.on).toBe(true)
    expect(page.props.tokenScopes).not.toContain('containers:use')
  })

  it('is nobody without one of the permissions', async () => {
    for (const permission of needed) {
      signIn(false, [permission])
      await expect(McpPageEntry()).rejects.toThrow('not-found')
    }
  })

  it('is an administrator also while the server is off', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [] } as never)
    signIn(true, needed)
    expect((await McpPageEntry()).props.on).toBe(false)
    expect(requireFeature).toHaveBeenCalledWith('feature.workflows')
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readAssistantTokens } from '@/server/users/assistant-tokens'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { McpPageEntry } from './mcp-page-entry'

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
vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: () => defaultAccessRules }))
vi.mock('@/server/persistence/own-assistant-limits-repository', () => ({ readOwnAssistantLimits: () => null }))
vi.mock('@/server/users/assistant-tokens', () => ({
  readAssistantTokens: vi.fn(() => Promise.resolve([])),
  readOwnAssistantTokens: () => Promise.resolve([])
}))
vi.mock('./mcp-page', () => ({ McpPage: () => null }))

const signIn = (isPlatformAdmin: boolean, permissions: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    isPlatformAdmin,
    effectivePermissions: Object.fromEntries(permissions.map(id => [id, true]))
  } as never)
const needed = ['api-tokens:manage', 'automations:run']

describe('who opens the MCP page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [previewFeature('feature.mcp', 'automations')] } as never)
  })

  it('is nobody without one of the permissions', async () => {
    for (const permission of needed) {
      signIn(false, [permission])
      await expect(McpPageEntry({})).rejects.toThrow('not-found')
    }
  })

  it('is an administrator also while the server is off', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [] } as never)
    signIn(true, needed)
    const { on, access } = (await McpPageEntry({})).props
    expect(on).toBe(false)
    expect(requireFeature).toHaveBeenCalledWith('feature.workflows')
    expect(access).toMatchObject({ rules: defaultAccessRules, tokens: [] })
  })

  it('gives others neither the lists of commands nor the tokens of other people', async () => {
    signIn(false, needed)
    const { access } = (await McpPageEntry({})).props
    expect(requireFeature).toHaveBeenCalledWith('feature.mcp')
    expect(Object.keys(access.rules).toSorted()).toEqual(['assistantRules', 'shell'])
    expect(access.tokens).toBeNull()
    expect(readAssistantTokens).not.toHaveBeenCalled()
  })
})

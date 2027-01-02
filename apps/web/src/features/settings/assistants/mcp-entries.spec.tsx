import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { loadFeatureFlags, requireFeature } from '@/server/orchestrator/features'
import { readEveryAssistant, readOwnAssistant } from '@/server/users/assistants'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { AssistantEntry, ConnectAssistantEntry, McpAdministrationEntry, McpPageEntry } from './mcp-entries'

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
vi.mock('@/server/users/assistants', () => ({
  readEveryAssistant: vi.fn(() => Promise.resolve([])),
  readOwnAssistants: () => Promise.resolve([]),
  readOwnAssistant: vi.fn()
}))
vi.mock('./mcp-frame', () => ({ McpPage: () => null }))
vi.mock('./connect/connect-page', () => ({ ConnectAssistantPage: () => null }))
vi.mock('./detail/assistant-page', () => ({ AssistantPage: () => null }))

const signIn = (isPlatformAdmin: boolean, permissions: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    isPlatformAdmin,
    effectivePermissions: Object.fromEntries(permissions.map(id => [id, true]))
  } as never)
const needed = ['api-tokens:manage', 'automations:run']
const openAssistant = () => AssistantEntry({ params: Promise.resolve({ assistantId: 'claude' }) })

describe('who opens the MCP pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [previewFeature('feature.mcp', 'automations')] } as never)
  })

  it('is nobody without one of the permissions', async () => {
    for (const permission of needed) {
      signIn(false, [permission])
      for (const open of [() => McpPageEntry({}), ConnectAssistantEntry, openAssistant])
        await expect(open()).rejects.toThrow('not-found')
    }
  })

  it('is an administrator also while the server is off', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue({ features: [] } as never)
    signIn(true, needed)
    const { on, administration } = (await McpPageEntry({})).props
    expect(on).toBe(false)
    expect(requireFeature).toHaveBeenCalledWith('feature.workflows')
    expect(administration).toEqual({ rules: defaultAccessRules, everyone: [] })
  })

  it('gives others neither the lists of commands nor the assistants of other people', async () => {
    signIn(false, needed)
    expect((await McpPageEntry({})).props.administration).toBeNull()
    expect(requireFeature).toHaveBeenCalledWith('feature.mcp')
    expect(readEveryAssistant).not.toHaveBeenCalled()
    await expect(McpAdministrationEntry()).rejects.toThrow('not-found')
    expect(Object.keys((await ConnectAssistantEntry()).props.limit).toSorted()).toEqual(['assistantRules', 'shell'])
  })

  it('finds no assistant that is not one’s own', async () => {
    signIn(true, needed)
    vi.mocked(readOwnAssistant).mockResolvedValue(null)
    await expect(openAssistant()).rejects.toThrow('not-found')
  })
})

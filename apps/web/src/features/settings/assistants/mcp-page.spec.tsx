import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { actionOk } from '@/shared/actions/action-result'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { McpPage } from './mcp-page'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const navigation = vi.hoisted(() => ({ path: '/automations/mcp' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => navigation.path,
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/api-token-actions', () => ({ generateApiTokenAction: vi.fn() }))
vi.mock('@/server/users/actions/access-rules-actions', () => ({ saveAccessRulesAction: vi.fn() }))
vi.mock('@/server/users/actions/own-assistant-limits-actions', () => ({ saveOwnAssistantLimitsAction: vi.fn() }))
vi.mock('@/server/orchestrator/settings/actions', () => ({ updateFeatureFlagsAction: vi.fn() }))

const address = `${window.location.origin}/api/mcp`
const writeText = vi.fn<(text: string) => Promise<void>>()
const copied = async (name: string) => {
  writeText.mockReset().mockResolvedValue()
  fireEvent.click(screen.getByRole('button', { name }))
  await waitFor(() => expect(writeText).toHaveBeenCalled())
  return writeText.mock.calls[0][0]
}

const feature = previewFeature('feature.mcp', 'automations')
const manifestOf = (on: boolean) =>
  ({ revision: on ? 4 : 3, features: [{ ...feature, enabled: on, effective: on }] }) as FeatureFlagManifest

const show = ({ on = true, administrator = true }: { on?: boolean; administrator?: boolean } = {}) => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  return render(
    <FeatureFlagsProvider manifest={manifestOf(on)}>
      <McpPage
        on={on}
        tokenOffer={{ scopes: personalTokenScopeOptions(administrator), maxExpiryDays: 90 }}
        access={{ rules: defaultAccessRules, own: null, ownTokens: [], tokens: administrator ? [] : null }}
      />
    </FeatureFlagsProvider>
  )
}

beforeEach(() => {
  navigation.path = '/automations/mcp'
})

describe('the MCP page', () => {
  it('gives the address and a setup for each tool, with a placeholder for the token', async () => {
    show()
    expect(await copied('Copy address')).toBe(address)
    expect(await copied('Copy setup')).toBe(
      `claude mcp add --transport http rebroid --scope user ${address} --header "Authorization: Bearer <token>"`
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Codex' }))
    expect(await copied('Copy setup')).toBe(
      `[mcp_servers.rebroid]\nurl = "${address}"\nhttp_headers = { "Authorization" = "Bearer <token>" }`
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Other' }))
    expect(JSON.parse(await copied('Copy setup'))).toEqual({
      mcpServers: { rebroid: { type: 'http', url: address, headers: { Authorization: 'Bearer <token>' } } }
    })
  })

  it('turns the server on, with the revision that the page knows, and then shows the setup', async () => {
    vi.mocked(updateFeatureFlagsAction).mockResolvedValue(actionOk(manifestOf(true)) as never)
    show({ on: false })
    expect(screen.queryByRole('button', { name: 'Generate token' })).toBeNull()
    expect(screen.queryByText(address)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText(address)).toBeVisible()
    expect(screen.getByRole('switch', { name: 'MCP server' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Claude Code' })).toHaveFocus()
    expect(updateFeatureFlagsAction).toHaveBeenCalledWith({
      revision: 3,
      changes: [{ key: 'feature.mcp', enabled: true }]
    })
  })

  it('has its two sections by path, and the rules also while the server is off', () => {
    navigation.path = '/automations/mcp/access'
    show({ on: false })
    expect(screen.getByRole('link', { name: 'Connect' })).toHaveAttribute('href', '/automations/mcp')
    expect(screen.getByRole('link', { name: 'Tool access' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('radio', { name: 'Everyone' })).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
  })

  it('has no server switch for a person who is not an administrator', () => {
    show({ administrator: false })
    expect(screen.queryByRole('switch', { name: 'MCP server' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Generate token' })).toBeEnabled()
  })
})

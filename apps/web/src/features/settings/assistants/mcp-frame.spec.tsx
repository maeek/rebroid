import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { disconnectAssistantAction } from '@/server/users/actions/assistant-actions'
import { actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { rulesOfPreset } from '@/shared/model/settings/assistant-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { McpPage } from './mcp-frame'
import type { AssistantSummary } from '@/shared/contracts/assistant'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const navigation = vi.hoisted(() => ({ path: '/automations/mcp', refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: navigation.refresh }),
  usePathname: () => navigation.path,
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/access-rules-actions', () => ({ saveAccessRulesAction: vi.fn() }))
vi.mock('@/server/users/actions/assistant-actions', () => ({ disconnectAssistantAction: vi.fn() }))
vi.mock('@/server/orchestrator/settings/actions', () => ({ updateFeatureFlagsAction: vi.fn() }))

const claude: AssistantSummary = {
  id: 'claude',
  name: 'Claude Code',
  tool: 'claudeCode',
  access: { assistantRules: rulesOfPreset('look'), shell: 'off' },
  createdAt: 1,
  expiresAt: Date.now() + 86400_000,
  lastUsedAt: null
}
const codex = { ...claude, id: 'codex', name: 'Laptop', tool: 'codex' as const, owner: { id: 'anna', name: 'Anna' } }

const feature = previewFeature('feature.mcp', 'automations')
const manifestOf = (on: boolean) =>
  ({ revision: on ? 4 : 3, features: [{ ...feature, enabled: on, effective: on }] }) as FeatureFlagManifest

const show = ({
  on = true,
  administrator = true,
  assistants = []
}: { on?: boolean; administrator?: boolean; assistants?: AssistantSummary[] } = {}) =>
  render(
    <FeatureFlagsProvider manifest={manifestOf(on)}>
      <McpPage
        on={on}
        assistants={assistants}
        administration={administrator ? { everyone: [codex], rules: defaultAccessRules } : null}
      />
    </FeatureFlagsProvider>
  )

beforeEach(() => {
  vi.clearAllMocks()
  navigation.path = '/automations/mcp'
})

describe('the MCP page', () => {
  it('leads to each assistant, with what it can do, and to connecting another one', () => {
    show({ assistants: [claude], administrator: false })
    const list = within(screen.getByRole('list', { name: 'Your assistants' }))
    expect(list.getByRole('link', { name: 'Claude Code' })).toHaveAttribute('href', '/automations/mcp/claude')
    expect(list.getAllByText('Look only')[0]).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Connect assistant' })).toHaveAttribute('href', '/automations/mcp/connect')
    expect(screen.queryByRole('switch', { name: 'MCP server' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Limit for all' })).toBeNull()
  })

  it('turns the server on, with the revision that the page knows, and then offers to connect', async () => {
    vi.mocked(updateFeatureFlagsAction).mockResolvedValue(actionOk(manifestOf(true)) as never)
    show({ on: false })
    expect(screen.queryByRole('link', { name: 'Connect assistant' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByRole('link', { name: 'Connect assistant' })).toHaveFocus()
    expect(screen.getByRole('switch', { name: 'MCP server' })).toBeChecked()
    expect(updateFeatureFlagsAction).toHaveBeenCalledWith({
      revision: 3,
      changes: [{ key: 'feature.mcp', enabled: true }]
    })
  })

  it('has the limit for all also while the server is off', () => {
    navigation.path = '/automations/mcp/limits'
    show({ on: false })
    expect(screen.getByRole('link', { name: 'Your assistants' })).toHaveAttribute('href', '/automations/mcp')
    expect(screen.getByRole('link', { name: 'Limit for all' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('radiogroup', { name: 'The most an assistant can do' })).toBeVisible()
    expect(screen.getByText(/^The MCP server is off\./)).toBeVisible()
  })

  it('lets an administrator disconnect the assistant of somebody else, and nothing more', async () => {
    vi.mocked(disconnectAssistantAction).mockResolvedValue(actionOk(true))
    navigation.path = '/automations/mcp/everyone'
    show()
    const list = within(screen.getByRole('list', { name: 'Everyone’s assistants' }))
    expect(list.getByText('Anna')).toBeVisible()
    expect(list.queryByRole('link')).toBeNull()
    fireEvent.click(list.getByRole('button', { name: 'Disconnect Laptop of Anna' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(navigation.refresh).toHaveBeenCalled())
    expect(disconnectAssistantAction).toHaveBeenCalledWith('codex')
  })
})

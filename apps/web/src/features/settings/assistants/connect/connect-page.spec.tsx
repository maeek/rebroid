import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { connectAssistantAction } from '@/server/users/actions/assistant-actions'
import { actionOk } from '@/shared/actions/action-result'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { rulesOfPreset } from '@/shared/model/settings/assistant-rules'
import { ConnectAssistantPage } from './connect-page'
import type { AssistantAccess } from '@/shared/model/settings/assistant-access'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/automations/mcp/connect',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/assistant-actions', () => ({ connectAssistantAction: vi.fn() }))

const address = `${window.location.origin}/api/mcp`
const writeText = vi.fn<(text: string) => Promise<void>>()
const copied = async (name: string) => {
  writeText.mockReset().mockResolvedValue()
  fireEvent.click(screen.getByRole('button', { name }))
  await waitFor(() => expect(writeText).toHaveBeenCalled())
  return writeText.mock.calls[0][0]
}
const show = (limit: AssistantAccess = defaultAccessRules, maxExpiryDays = 90) => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  render(
    <ConnectAssistantPage
      limit={limit}
      account={{ isPlatformAdmin: true, permissions: {} }}
      maxExpiryDays={maxExpiryDays}
    />
  )
}
const choose = (group: string, name: RegExp) =>
  fireEvent.click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }))
const connect = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  await screen.findByRole('button', { name: 'Copy setup' })
}

describe('connecting an assistant', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(connectAssistantAction).mockImplementation(({ name, tool, access }) =>
      Promise.resolve(
        actionOk({
          assistant: { id: 'new', name, tool, access, createdAt: 1, expiresAt: 2, lastUsedAt: null },
          credential: 'rbm_new'
        })
      )
    )
  })

  it('needs no more than one press for Claude Code, and hides the token that it copies', async () => {
    show()
    await connect()
    expect(connectAssistantAction).toHaveBeenCalledWith({
      name: 'Claude Code',
      tool: 'claudeCode',
      access: { assistantRules: rulesOfPreset('manage'), shell: 'listed' },
      expiryDays: 90
    })
    expect(screen.getByRole('heading', { name: 'Claude Code is ready to connect' })).toHaveFocus()
    expect(await copied('Copy setup')).toBe(
      `claude mcp add --transport http rebroid --scope user ${address} --header "Authorization: Bearer rbm_new"`
    )
    expect(await copied('Copy token only')).toBe('rbm_new')
    expect(document.body).not.toHaveTextContent('rbm_new')
  })

  it('writes the setup for Codex, which then follows whatever the administrator allows', async () => {
    show()
    choose('AI tool', /^Codex/)
    choose('What it can do', /^Everything allowed/)
    await connect()
    expect(connectAssistantAction).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Codex', tool: 'codex', access: null })
    )
    expect(await copied('Copy setup')).toBe(
      `[mcp_servers.rebroid]\nurl = "${address}"\nhttp_headers = { "Authorization" = "Bearer rbm_new" }`
    )
  })

  it('asks for the name of another tool', async () => {
    show()
    choose('AI tool', /^Other/)
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Cursor' } })
    await connect()
    expect(JSON.parse(await copied('Copy setup'))).toEqual({
      mcpServers: { rebroid: { type: 'http', url: address, headers: { Authorization: 'Bearer rbm_new' } } }
    })
  })

  it('offers no more than the administrator allows', async () => {
    show({ assistantRules: rulesOfPreset('look'), shell: 'off' }, 7)
    const tiles = within(screen.getByRole('radiogroup', { name: 'What it can do' }))
    expect(tiles.getByRole('radio', { name: /^Look only/ })).toBeChecked()
    expect(tiles.getByRole('radio', { name: /^Manage machines/ })).toHaveAttribute('aria-disabled', 'true')
    await connect()
    expect(connectAssistantAction).toHaveBeenCalledWith(expect.objectContaining({ expiryDays: 7 }))
  })
})

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { McpPageClient } from './page-client'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/automations/mcp',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/api-token-actions', () => ({ generateApiTokenAction: vi.fn() }))

const address = `${window.location.origin}/api/mcp`
const writeText = vi.fn<(text: string) => Promise<void>>()
const copied = async (name: string) => {
  writeText.mockReset().mockResolvedValue()
  fireEvent.click(screen.getByRole('button', { name }))
  await waitFor(() => expect(writeText).toHaveBeenCalled())
  return writeText.mock.calls[0][0]
}

const show = (on = true) => {
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  return render(
    <McpPageClient
      on={on}
      tokenScopes={personalTokenScopeOptions(false)}
      tokenMaxExpiryDays={90}
    />
  )
}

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

  it('says only where to turn the server on while it is off', () => {
    show(false)
    expect(screen.getByRole('link', { name: 'AI assistants' })).toHaveAttribute(
      'href',
      '/admin/integrations/assistants'
    )
    expect(screen.queryByRole('button', { name: 'Generate token' })).toBeNull()
    expect(screen.queryByText(address)).toBeNull()
  })
})

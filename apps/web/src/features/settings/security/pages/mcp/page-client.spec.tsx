import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { generateApiTokenAction } from '@/server/users/actions/api-token-actions'
import { actionOk } from '@/shared/actions/action-result'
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

  it('puts a new token into what is copied, and never on the screen', async () => {
    const token = { id: 'new', name: 'Laptop', scopes: [], createdAt: 1, expiresAt: 2, lastUsedAt: null }
    vi.mocked(generateApiTokenAction).mockResolvedValue(actionOk({ token, credential: 'test-only-bearer' }))
    const { container } = show()
    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('radio', { name: 'AI assistant' })).toBeChecked()
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Laptop' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Generate token' }))
    await screen.findByRole('button', { name: 'Copy token' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const [{ scopes }] = vi.mocked(generateApiTokenAction).mock.calls[0]
    expect(scopes).toContain('machines:control')
    expect(scopes).not.toContain('machines:shell')
    expect(await copied('Copy token')).toBe('test-only-bearer')
    expect(await copied('Copy setup')).toContain('Bearer test-only-bearer')
    expect(container).not.toHaveTextContent('test-only-bearer')
  })

  it('says only where to turn the server on while it is off', () => {
    show(false)
    expect(screen.getByRole('link', { name: 'Features' })).toHaveAttribute('href', '/admin/system/features')
    expect(screen.queryByRole('button', { name: 'Generate token' })).toBeNull()
    expect(screen.queryByText(address)).toBeNull()
  })
})

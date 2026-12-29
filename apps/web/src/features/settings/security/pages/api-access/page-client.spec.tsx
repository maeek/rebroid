import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { saveAccessRulesAction } from '@/server/users/actions/access-rules-actions'
import { actionOk } from '@/shared/actions/action-result'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { ApiAccessPageClient } from './page-client'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/integrations/api-access',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/access-rules-actions', () => ({ saveAccessRulesAction: vi.fn() }))

const show = (assistantsOn = true) =>
  render(
    <ApiAccessPageClient
      initialRules={{ ...defaultAccessRules, androidCommands: ['getprop'] }}
      assistantsOn={assistantsOn}
    />
  )

describe('the API access page', () => {
  it('says where assistants connect, or that the server is off', () => {
    const { unmount } = show()
    expect(screen.getByRole('link', { name: 'MCP' })).toHaveAttribute('href', '/automations/mcp')
    unmount()
    show(false)
    expect(screen.queryByRole('link', { name: 'MCP' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Features' })).toHaveAttribute('href', '/admin/system/features')
  })

  it('keeps the text as typed, and saves one command from each line', async () => {
    vi.mocked(saveAccessRulesAction).mockImplementation(rules => Promise.resolve(actionOk(rules)))
    show()
    const field = screen.getByRole('textbox', { name: 'On Android devices' })
    fireEvent.change(field, { target: { value: 'getprop\npm  list\n' } })
    expect(field).toHaveValue('getprop\npm  list\n')
    fireEvent.click(screen.getByRole('switch', { name: 'Other Docker containers' }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() =>
      expect(saveAccessRulesAction).toHaveBeenCalledWith({
        ...defaultAccessRules,
        dockerContainers: true,
        androidCommands: ['getprop', 'pm list']
      })
    )
  })

  it('says when a line has shell syntax, and hides the lists while they do not count', () => {
    show()
    const field = screen.getByRole('textbox', { name: 'On Android devices' })
    fireEvent.change(field, { target: { value: 'ls | sh' } })
    expect(field).toHaveAttribute('aria-invalid', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'None' }))
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

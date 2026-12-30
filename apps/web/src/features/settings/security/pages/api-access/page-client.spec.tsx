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

  it('saves what assistants may do, and counts each action', async () => {
    vi.mocked(saveAccessRulesAction).mockImplementation(rules => Promise.resolve(actionOk(rules)))
    show()
    fireEvent.click(screen.getByRole('switch', { name: 'Stop and restart' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Run saved workflows' }))
    expect(screen.getByText(/2 unsaved changes/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() =>
      expect(saveAccessRulesAction).toHaveBeenCalledWith({
        ...defaultAccessRules,
        androidCommands: ['getprop'],
        assistantActions: { ...defaultAccessRules.assistantActions, stopMachines: false, runWorkflows: false }
      })
    )
  })

  describe('the dialog of a list', () => {
    const open = () => {
      show()
      fireEvent.click(screen.getByRole('button', { name: 'Edit commands: On Android devices' }))
      return screen.getByRole('textbox', { name: 'Command' })
    }
    const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

    it('says what a command would change while it is typed', () => {
      const field = open()
      const add = screen.getByRole('button', { name: 'Add' })
      type(field, 'getprop ro.product.model')
      expect(screen.getByText('Already allowed by “getprop”.')).toBeInTheDocument()
      expect(add).toBeDisabled()
      type(field, 'pm  list')
      expect(screen.getByText(/everything that begins with “pm list”/)).toBeInTheDocument()
      expect(add).toBeEnabled()
      type(field, 'ls | sh')
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByRole('button', { name: 'Save commands' })).toBeDisabled()
    })

    it('saves the list alone, with what is still in the field', async () => {
      vi.mocked(saveAccessRulesAction).mockImplementation(rules => Promise.resolve(actionOk(rules)))
      show()
      fireEvent.click(screen.getByRole('switch', { name: 'Other Docker containers' }))
      fireEvent.click(screen.getByRole('button', { name: 'Edit commands: On Android devices' }))
      const field = screen.getByRole('textbox', { name: 'Command' })
      type(field, 'df')
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(field).toHaveValue('')
      fireEvent.click(screen.getByRole('button', { name: 'Remove getprop' }))
      type(field, 'uptime')
      fireEvent.click(screen.getByRole('button', { name: 'Save commands' }))
      await waitFor(() =>
        expect(saveAccessRulesAction).toHaveBeenLastCalledWith({
          ...defaultAccessRules,
          androidCommands: ['df', 'uptime']
        })
      )
      await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Command' })).toBeNull())
      expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument()
      expect(screen.getByRole('switch', { name: 'Other Docker containers' })).toBeChecked()
    })

    it('takes several lines at once, or none when one is not a command', () => {
      const field = open()
      const paste = (text: string) => fireEvent.paste(field, { clipboardData: { getData: () => text } })
      paste('df\nls; reboot')
      expect(field).toHaveValue('ls; reboot')
      expect(screen.queryByRole('button', { name: 'Remove df' })).toBeNull()
      paste('df\nls\n')
      expect(screen.getByRole('button', { name: 'Remove df' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Remove ls' })).toBeInTheDocument()
    })
  })

  it('hides the lists while they do not count', () => {
    show()
    fireEvent.click(screen.getByRole('radio', { name: 'None' }))
    expect(screen.queryByRole('button', { name: /^Edit commands/ })).toBeNull()
  })
})

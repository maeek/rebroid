import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  changeAssistantAction,
  disconnectAssistantAction,
  renewAssistantAction
} from '@/server/users/actions/assistant-actions'
import { actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { fullAssistantAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import { assistantAreas, rulesOfPreset, withAssistantLevel } from '@/shared/model/settings/assistant-rules'
import { AssistantPage } from './assistant-page'
import type { AssistantSummary } from '@/shared/contracts/assistant'
import type { AssistantAccount } from '@/shared/model/settings/assistant-account'

const navigation = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), ...navigation }),
  usePathname: () => '/automations/mcp/claude',
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/users/actions/assistant-actions', () => ({
  changeAssistantAction: vi.fn(),
  renewAssistantAction: vi.fn(),
  disconnectAssistantAction: vi.fn()
}))

const assistant: AssistantSummary = {
  id: 'claude',
  name: 'Claude',
  tool: 'claudeCode',
  access: null,
  createdAt: 1,
  expiresAt: Date.now() + 86400_000,
  lastUsedAt: null
}
const administrator: AssistantAccount = { isPlatformAdmin: true, permissions: {} }
const limit: AssistantAccess = {
  assistantRules: withAssistantLevel(
    assistantAreas.find(({ id }) => id === 'vm')!,
    defaultAccessRules.assistantRules,
    'standard'
  ),
  shell: 'listed'
}

const show = (access: AssistantAccess | null = null, account = administrator, most = limit) =>
  render(
    <FeatureFlagsProvider manifest={null}>
      <AssistantPage
        assistant={{ ...assistant, access }}
        limit={most}
        account={account}
        maxExpiryDays={90}
      />
    </FeatureFlagsProvider>
  )

const area = (name: string) => within(screen.getByRole('region', { name }))
const open = (name: string) => fireEvent.click(area(name).getByRole('button', { name: new RegExp(`^${name}`) }))
const level = (name: string, option: string) =>
  within(area(name).getByRole('radiogroup', { name: `Access to ${name}` })).getByRole('radio', { name: option })
const preset = (name: RegExp | string) =>
  within(screen.getByRole('radiogroup', { name: 'What it can do' })).getByRole('radio', { name })
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save/ }))

describe('the page of an assistant', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(changeAssistantAction).mockImplementation((_id, { assistantRules, shell }) =>
      Promise.resolve(
        actionOk({
          ...assistant,
          access: {
            assistantRules: { ...fullAssistantAccess.assistantRules, ...assistantRules },
            shell: shell ?? 'any'
          }
        })
      )
    )
  })

  it('sends only what the person changed, and nothing that the administrator did', async () => {
    show()
    expect(preset('Everything allowed')).toBeChecked()
    open('Virtual machines')
    const snapshots = area('Virtual machines').getByRole('switch', { name: 'Take snapshots' })
    fireEvent.click(snapshots)
    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument()
    fireEvent.click(snapshots)
    expect(screen.queryByText(/unsaved change/i)).toBeNull()
    fireEvent.click(snapshots)
    save()
    await waitFor(() =>
      expect(changeAssistantAction).toHaveBeenCalledWith('claude', { assistantRules: { 'vm.snapshot': false } })
    )
  })

  it('counts no change where a person comes back to what held, whatever the administrator turned off', () => {
    show()
    fireEvent.click(level('Virtual machines', 'View'))
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument()
    fireEvent.click(level('Virtual machines', 'Standard'))
    fireEvent.click(level('Shell commands', 'None'))
    fireEvent.click(level('Shell commands', 'Listed'))
    expect(screen.queryByText(/unsaved change/i)).toBeNull()
  })

  it('locks what the administrator does not allow and says why', () => {
    show()
    expect(level('Virtual machines', 'Standard')).toBeChecked()
    expect(level('Virtual machines', 'Full')).toHaveAttribute('aria-disabled', 'true')
    expect(
      area('Virtual machines').getByRole('radiogroup', { name: 'Access to Virtual machines' })
    ).toHaveAccessibleDescription(/^\d+ of 11 actions available to you$/)
    open('Virtual machines')
    const remove = area('Virtual machines').getByRole('switch', { name: 'Delete machines and their disks' })
    expect(remove).toHaveAttribute('aria-disabled', 'true')
    expect(remove).toHaveAccessibleDescription('Can lose data The administrator does not allow this.')
    open('Docker')
    for (const action of area('Docker').getAllByRole('switch')) {
      expect(action).toHaveAttribute('aria-disabled', 'true')
      expect(action).toHaveAccessibleDescription(/The administrator does not allow this$/)
    }
    expect(level('Shell commands', 'All')).toHaveAttribute('aria-disabled', 'true')
    open('Shell commands')
    expect(screen.queryByRole('button', { name: /^Edit commands/ })).toBeNull()
  })

  it('locks what the account itself cannot do, and names the permission', () => {
    show(null, { isPlatformAdmin: false, permissions: { 'virtual-machines:view': true } }, fullAssistantAccess)
    open('Virtual machines')
    const start = area('Virtual machines').getByRole('switch', { name: 'Start and resume' })
    expect(start).toHaveAttribute('aria-disabled', 'true')
    expect(start).toHaveAccessibleDescription(/^You lack the permission Virtual machines: /)
    expect(area('Docker').getByText('Your account has no access')).toBeVisible()
  })

  it('keeps a wider choice than the administrator allows, and turns on only what was off', async () => {
    show({ assistantRules: rulesOfPreset('manage'), shell: 'listed' })
    expect(preset(/^Manage machines/)).toBeChecked()
    fireEvent.click(preset('Everything allowed'))
    save()
    const opened = assistantAreas.filter(({ id }) => ['docker', 'host', 'admin'].includes(id))
    await waitFor(() =>
      expect(changeAssistantAction).toHaveBeenCalledWith('claude', {
        assistantRules: Object.fromEntries(opened.flatMap(({ rules }) => rules.map(({ id }) => [id, true]))),
        shell: 'any'
      })
    )
    await waitFor(() => expect(screen.queryByText(/unsaved change/i)).toBeNull())
  })

  it('renews the token with a setup that replaces the old one', async () => {
    vi.mocked(renewAssistantAction).mockResolvedValue(actionOk({ assistant, credential: 'rbm_new' }))
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Renew token' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: 'Renew' }))
    fireEvent.click(await dialog.findByRole('button', { name: 'Copy setup' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0][0]).toMatch(/^claude mcp remove rebroid.*\nclaude mcp add .*Bearer rbm_new"$/)
    expect(renewAssistantAction).toHaveBeenCalledWith('claude', 90)
    expect(dialog.queryByText(/rbm_new/)).toBeNull()
  })

  it('goes back to the list once the assistant is disconnected', async () => {
    vi.mocked(disconnectAssistantAction).mockResolvedValue(actionOk(true))
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('/automations/mcp'))
  })
})

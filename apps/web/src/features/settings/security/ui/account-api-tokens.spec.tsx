import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { generateApiTokenAction, revokeApiTokenAction } from '@/server/users/actions/api-token-actions'
import { actionOk } from '@/shared/actions/action-result'
import { personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { AccountApiTokens } from './account-api-tokens'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/users/actions/api-token-actions', () => ({
  generateApiTokenAction: vi.fn(),
  revokeApiTokenAction: vi.fn()
}))
const token = {
  id: 'example',
  name: 'Release service',
  scopes: ['runs:read' as const],
  createdAt: 100,
  expiresAt: 200,
  lastUsedAt: null
}
const choose = async (area: string, level: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: area }))
  const option = await screen.findByRole('option', { name: level })
  fireEvent.pointerDown(option, { pointerType: 'mouse' })
  fireEvent.click(option)
}

describe('personal token controls', () => {
  it('shows the credential once and clears it when the dialog closes', async () => {
    vi.mocked(generateApiTokenAction).mockResolvedValue(actionOk({ token, credential: 'test-only-bearer' }))
    render(
      <AccountApiTokens
        tokens={[]}
        scopes={['runs:read', 'runs:cancel']}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Release service' } })
    const submit = within(screen.getByRole('dialog')).getByRole('button', { name: 'Generate token' })
    expect(submit).toBeDisabled()
    await choose('Runs', 'View')
    fireEvent.click(submit)
    expect(await screen.findByText('test-only-bearer')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByText('test-only-bearer')).toBeNull())
    expect(generateApiTokenAction).toHaveBeenCalledWith({
      name: 'Release service',
      scopes: ['runs:read'],
      expiryDays: 30
    })
  })
  it('starts from a preset, and says which scopes a change leaves', async () => {
    render(
      <AccountApiTokens
        tokens={[]}
        scopes={personalTokenScopeOptions(false)}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }))
    fireEvent.click(await screen.findByRole('radio', { name: 'AI assistant' }))
    expect(screen.getByRole('combobox', { name: 'AI assistant' })).toHaveTextContent('Control')
    expect(screen.getByText(/machines:control/)).not.toHaveTextContent('machines:shell')
    await choose('AI assistant', 'Control and shell')
    expect(screen.getByText(/machines:control/)).toHaveTextContent('machines:shell')
    expect(screen.getByRole('radio', { name: 'Custom' })).toBeChecked()
    expect(screen.queryByRole('combobox', { name: 'Docker containers' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'View only' }))
    expect(screen.getByRole('combobox', { name: 'AI assistant' })).toHaveTextContent('No access')
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }))
    expect(screen.getByRole('combobox', { name: 'Virtual machines' })).toHaveTextContent('View')
  })
  it('says what a token may do in words, and names what an older form gave besides', () => {
    render(
      <AccountApiTokens
        tokens={[{ ...token, scopes: ['runs:read', 'runs:start', 'apks:read', 'apks:write'] }]}
        scopes={[]}
      />
    )
    expect(screen.getByText('Runs: View')).toBeVisible()
    expect(screen.getByText('APKs: View and change')).toBeVisible()
    expect(screen.getByText('runs:start')).toBeVisible()
  })
  it('keeps owner revocation available when issuance permission is removed', async () => {
    vi.mocked(revokeApiTokenAction).mockResolvedValue(actionOk(true))
    render(
      <AccountApiTokens
        tokens={[token]}
        scopes={[]}
      />
    )
    expect(screen.queryByRole('button', { name: 'Generate token' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Release service' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke token' }))
    await waitFor(() => expect(revokeApiTokenAction).toHaveBeenCalledWith('example'))
  })
})

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { generateApiTokenAction, revokeApiTokenAction } from '@/server/users/actions/api-token-actions'
import { actionOk } from '@/shared/actions/action-result'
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
    const choices = within(screen.getByRole('group', { name: 'Scopes' }))
    fireEvent.click(choices.getByRole('checkbox', { name: 'runs:read' }))
    fireEvent.click(choices.getByRole('checkbox', { name: 'runs:cancel' }))
    fireEvent.click(choices.getByRole('checkbox', { name: 'runs:cancel' }))
    expect(choices.getByRole('checkbox', { name: 'runs:read' })).toBeChecked()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Generate token' }))
    expect(await screen.findByText('test-only-bearer')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByText('test-only-bearer')).toBeNull())
    expect(generateApiTokenAction).toHaveBeenCalledWith({
      name: 'Release service',
      scopes: ['runs:read'],
      expiryDays: 30
    })
  })
  it('says what the scope for virtual machines adds to the others', async () => {
    render(
      <AccountApiTokens
        tokens={[]}
        scopes={['runs:start', 'virtual-machines:use']}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }))
    const scope = await screen.findByRole('checkbox', { name: 'virtual-machines:use' })
    expect(screen.queryByText(/also apply to workflows/)).toBeNull()
    fireEvent.click(scope)
    expect(screen.getByText(/also apply to workflows for your virtual machines/)).toBeVisible()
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

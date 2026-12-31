import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  readExternalTcpPolicyAction,
  updateExternalTcpPolicyAction
} from '@/server/orchestrator/external-devices/broker-actions'
import { AllowedEndpointsSection } from './allowed-endpoints-section'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({
  readExternalTcpPolicyAction: vi.fn(),
  updateExternalTcpPolicyAction: vi.fn()
}))

const endpoint = '192.168.1.20:5555'
const network = '192.168.1.0/24'
const updatePolicy = vi.mocked(updateExternalTcpPolicyAction)
const readPolicy = vi.mocked(readExternalTcpPolicyAction)

beforeEach(() => {
  updatePolicy.mockReset()
  readPolicy.mockReset()
})

it('replaces the allowlist from text, one CIDR per line', async () => {
  updatePolicy.mockResolvedValue({
    ok: true,
    requestId: 'policy-text',
    data: { revision: 4, endpoints: [endpoint, network, '10.20.0.0/16'] }
  })
  render(<AllowedEndpointsSection initialPolicy={{ revision: 3, endpoints: [endpoint] }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit as text' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit TCP allowlist' }))
  const text = dialog.getByRole('textbox', { name: 'One range per line' })
  expect(text).toHaveValue(endpoint)

  fireEvent.change(text, { target: { value: `${endpoint}\n${network}\n10.20.0.1/16\n10.30.0.9:5555` } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save list' }))
  expect(await dialog.findByText(/Line 3: Enter an IPv4 CIDR/)).toBeVisible()
  expect(dialog.getByText(/Line 4: Enter an IPv4 CIDR/)).toBeVisible()
  expect(updatePolicy).not.toHaveBeenCalled()

  fireEvent.change(text, { target: { value: `${endpoint}\n${network}\n# office\n10.20.0.0/16\n${network}` } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save list' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(updatePolicy).toHaveBeenCalledWith({ revision: 3, endpoints: [endpoint, network, '10.20.0.0/16'] })
  expect(screen.getByRole('button', { name: 'Remove 10.20.0.0/16' })).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Allowlist saved with 3 entries.')
})

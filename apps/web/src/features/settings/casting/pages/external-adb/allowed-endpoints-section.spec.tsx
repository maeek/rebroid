import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { updateExternalTcpPolicyAction } from '@/server/orchestrator/external-devices/broker-actions'
import { AllowedEndpointsSection } from './allowed-endpoints-section'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({ updateExternalTcpPolicyAction: vi.fn() }))

const endpoint = '192.168.1.20:5555'
const network = '192.168.1.0/24'
const updatePolicy = vi.mocked(updateExternalTcpPolicyAction)

beforeEach(() => {
  updatePolicy.mockReset()
})

it('validates the CIDR and lists it only after it is saved', async () => {
  updatePolicy.mockResolvedValue({
    ok: true,
    requestId: 'policy-save',
    data: { revision: 1, endpoints: [network] }
  })
  render(<AllowedEndpointsSection initialPolicy={{ revision: 0, endpoints: [] }} />)
  expect(screen.getByText('No addresses are allowed yet.')).toBeVisible()

  const input = screen.getByRole('textbox', { name: 'IPv4 CIDR range' })
  expect(input).toHaveAccessibleDescription(/replaces the deployment defaults/)
  fireEvent.change(input, { target: { value: '192.168.1.20/24' } })
  fireEvent.click(screen.getByRole('button', { name: 'Allow network' }))
  expect(input).toHaveAccessibleDescription(/Enter an IPv4 CIDR/)
  expect(updatePolicy).not.toHaveBeenCalled()

  fireEvent.change(input, { target: { value: network } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByRole('button', { name: `Remove ${network}` })).toBeVisible()
  expect(updatePolicy).toHaveBeenCalledWith({ revision: 0, endpoints: [network] })
  expect(screen.getByRole('status')).toHaveTextContent(`${network} allowed.`)
  expect(screen.getByText('256 addresses')).toBeVisible()
  expect(input).toHaveValue('')
})

it('keeps the address in the field when saving fails', async () => {
  updatePolicy.mockResolvedValue({
    ok: false,
    requestId: 'policy-conflict',
    error: {
      code: 'conflict',
      message: 'The allowed endpoints changed. Reload before saving.',
      requestId: 'policy-conflict'
    }
  })
  render(<AllowedEndpointsSection initialPolicy={{ revision: 2, endpoints: [] }} />)
  const input = screen.getByRole('textbox', { name: 'IPv4 CIDR range' })
  fireEvent.change(input, { target: { value: network } })
  fireEvent.click(screen.getByRole('button', { name: 'Allow network' }))
  expect(await screen.findByText(/Reference policy-conflict/)).toBeVisible()
  expect(input).toHaveValue(network)
  expect(screen.queryByRole('button', { name: `Remove ${network}` })).not.toBeInTheDocument()
})

it('only removes an endpoint after confirmation and can save an empty allowlist', async () => {
  updatePolicy.mockResolvedValue({
    ok: true,
    requestId: 'policy-save',
    data: { revision: 2, endpoints: [] }
  })
  render(<AllowedEndpointsSection initialPolicy={{ revision: 1, endpoints: [endpoint] }} />)
  expect(screen.getByText('Single address, port 5555')).toBeVisible()
  const remove = screen.getByRole('button', { name: `Remove ${endpoint}` })
  fireEvent.click(remove)
  const dialog = within(screen.getByRole('dialog', { name: 'Remove TCP access?' }))
  expect(dialog.getByText(/Devices that lose TCP access will disconnect/)).toBeVisible()
  expect(updatePolicy).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(await screen.findByRole('button', { name: `Remove ${endpoint}` })).toBeVisible()
  expect(updatePolicy).not.toHaveBeenCalled()

  fireEvent.click(remove)
  fireEvent.click(screen.getByRole('button', { name: 'Remove access' }))
  expect(await screen.findByText('No addresses are allowed yet.')).toBeVisible()
  expect(updatePolicy).toHaveBeenCalledWith({ revision: 1, endpoints: [] })
  expect(screen.getByText(`${endpoint} removed from the allowlist.`)).toHaveAttribute('role', 'status')
})

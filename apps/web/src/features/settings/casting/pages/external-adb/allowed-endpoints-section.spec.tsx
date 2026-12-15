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
    requestId: 'policy-failed',
    error: {
      code: 'upstream_unavailable',
      message: 'Could not save allowed TCP endpoints.',
      requestId: 'policy-failed'
    }
  })
  render(<AllowedEndpointsSection initialPolicy={{ revision: 2, endpoints: [] }} />)
  const input = screen.getByRole('textbox', { name: 'IPv4 CIDR range' })
  fireEvent.change(input, { target: { value: network } })
  fireEvent.click(screen.getByRole('button', { name: 'Allow network' }))
  expect(await screen.findByText(/Reference policy-failed/)).toBeVisible()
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

it('notes the deployment defaults and keeps the text after a revision conflict', async () => {
  updatePolicy
    .mockResolvedValueOnce({
      ok: false,
      requestId: 'policy-conflict',
      error: { code: 'conflict', message: 'The allowed endpoints changed.', requestId: 'policy-conflict' }
    })
    .mockResolvedValueOnce({ ok: true, requestId: 'policy-save', data: { revision: 2, endpoints: [network] } })
  readPolicy.mockResolvedValue({ ok: true, requestId: 'policy-read', data: { revision: 1, endpoints: [endpoint] } })
  render(<AllowedEndpointsSection initialPolicy={{ revision: 0, endpoints: [] }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit as text' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit TCP allowlist' }))
  expect(dialog.getByText(/replaces the deployment defaults/)).toBeVisible()
  const text = dialog.getByRole('textbox', { name: 'One range per line' })
  fireEvent.change(text, { target: { value: network } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save list' }))

  expect(await dialog.findByText(/Someone else changed the allowlist while you were editing/)).toBeVisible()
  expect(text).toHaveValue(network)
  expect(updatePolicy).toHaveBeenLastCalledWith({ revision: 0, endpoints: [network] })

  fireEvent.click(dialog.getByRole('button', { name: 'Save list' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(updatePolicy).toHaveBeenLastCalledWith({ revision: 1, endpoints: [network] })
})

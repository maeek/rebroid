import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WirelessPairingPanel } from './wireless-pairing-panel'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({
  allowExternalDeviceAddressAction: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn(() => new Promise(() => {})) }))

it('shows which way of pairing is selected and switches between them', () => {
  render(
    <WirelessPairingPanel
      canManageBroker={false}
      initialAddress=''
      onPaired={vi.fn()}
    />
  )
  expect(screen.getByRole('radiogroup', { name: 'Pairing method' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'QR code' })).toBeChecked()
  expect(screen.getByRole('img')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('radio', { name: 'Pairing code' }))
  expect(screen.getByRole('radio', { name: 'Pairing code' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'QR code' })).not.toBeChecked()
  expect(screen.queryByRole('img')).toBeNull()
})

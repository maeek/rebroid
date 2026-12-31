import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { allowExternalDeviceAddressAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ExternalDeviceRegistrationDialog } from './registration-dialog'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({ allowExternalDeviceAddressAction: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

describe('external device registration', () => {
  beforeEach(() => vi.resetAllMocks())

  it('allows the device address and rechecks without leaving registration', async () => {
    vi.mocked(sendBff)
      .mockResolvedValueOnce({ status: 'waiting' })
      .mockResolvedValueOnce({ status: 'not_allowed' })
      .mockResolvedValueOnce({ status: 'reachable' })
    vi.mocked(allowExternalDeviceAddressAction).mockResolvedValue({ ok: true, data: undefined, requestId: 'test' })
    render(
      <ExternalDeviceRegistrationDialog
        canConnect
        open
        onClose={vi.fn()}
        canEnrollUsb={false}
        canManageBroker
        onRegistered={vi.fn()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Enter TCP address manually' }))
    fireEvent.change(screen.getByRole('textbox', { name: /IP address/ }), { target: { value: '192.168.1.20' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: /TCP port/ }), { target: { value: '5555' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check connection' }))

    expect(await screen.findByText('Endpoint not approved')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Allow this device address' }))
    expect(await screen.findByText('TCP port reachable')).toBeVisible()
    expect(allowExternalDeviceAddressAction).toHaveBeenCalledWith('192.168.1.20:5555')
    expect(screen.getByRole('textbox', { name: /IP address/ })).toHaveValue('192.168.1.20')
  })
})

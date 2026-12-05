import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { allowExternalDeviceAddressAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { ExternalDeviceRegistrationDialog } from './registration-dialog'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({ allowExternalDeviceAddressAction: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

describe('external device registration', () => {
  beforeEach(() => vi.resetAllMocks())

  it('defaults to QR pairing and shows an actionable USB discovery result when USB is configured', async () => {
    vi.mocked(getBff).mockResolvedValue([])
    render(
      <ExternalDeviceRegistrationDialog
        canConnect
        open
        onClose={vi.fn()}
        canEnrollUsb
        onRegistered={vi.fn()}
      />
    )

    expect(screen.getByRole('button', { name: 'QR code' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('spinbutton', { name: /TCP port/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Use USB' }))
    expect(screen.queryByRole('combobox', { name: 'USB device' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: inventoryLabels.enroll })).toBeDisabled()
    expect(getBff).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Find USB devices' }))

    expect(await screen.findByText('No USB devices found on approved ports.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeEnabled()
    expect(getBff).toHaveBeenCalledWith(`${externalDeviceBffPath}/candidates`)
  })

  it('submits the TCP draft from the dialog and keeps it when registration fails', async () => {
    const onRegistered = vi.fn()
    vi.mocked(sendBff).mockRejectedValue(new Error('This device is already registered.'))
    render(
      <ExternalDeviceRegistrationDialog
        canConnect
        open
        onClose={vi.fn()}
        canEnrollUsb
        onRegistered={onRegistered}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Enter TCP address manually' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Test VM' } })
    fireEvent.change(screen.getByRole('textbox', { name: /IP address/ }), { target: { value: '192.168.1.20' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: /TCP port/ }), { target: { value: '5556' } })
    expect(screen.queryByRole('button', { name: 'Find USB devices' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: inventoryLabels.enroll }))

    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledWith(externalDeviceBffPath, {
        name: 'Test VM',
        transport: 'tcp',
        endpoint: '192.168.1.20:5556'
      })
    )
    expect(await screen.findByText('This device is already registered.')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Test VM')
    expect(screen.getByRole('spinbutton', { name: /TCP port/ })).toHaveValue(5556)
    expect(onRegistered).not.toHaveBeenCalled()
  })

  it('shows TCP enrollment directly for an enrollment-only account', () => {
    render(
      <ExternalDeviceRegistrationDialog
        canConnect={false}
        open
        onClose={vi.fn()}
        canEnrollUsb={false}
        onRegistered={vi.fn()}
      />
    )
    expect(screen.getByRole('textbox', { name: /IP address/ })).toBeVisible()
    expect(screen.queryByRole('radio', { name: 'USB' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Find USB devices' })).not.toBeInTheDocument()
  })

  it('checks a TCP endpoint before registration and clears the result when the endpoint changes', async () => {
    const onRegistered = vi.fn()
    vi.mocked(sendBff)
      .mockResolvedValueOnce({ status: 'waiting' })
      .mockResolvedValueOnce({ status: 'reachable' })
      .mockResolvedValueOnce({ status: 'refused' })
    render(
      <ExternalDeviceRegistrationDialog
        canConnect
        open
        onClose={vi.fn()}
        canEnrollUsb={false}
        onRegistered={onRegistered}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Enter TCP address manually' }))
    const check = screen.getByRole('button', { name: 'Check connection' })
    const port = screen.getByRole('spinbutton', { name: /TCP port/ })
    expect(port).toHaveValue(5555)
    expect(check).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: /IP address/ }), { target: { value: '192.168.1.20' } })
    fireEvent.click(check)

    expect(await screen.findByText('TCP port reachable')).toBeVisible()
    expect(sendBff).toHaveBeenNthCalledWith(2, `${externalDeviceBffPath}/tcp-check`, { endpoint: '192.168.1.20:5555' })
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('')

    fireEvent.change(port, { target: { value: '5556' } })
    expect(screen.queryByText('TCP port reachable')).not.toBeInTheDocument()
    fireEvent.click(check)

    expect(await screen.findByText('Connection refused')).toBeVisible()
    expect(sendBff).toHaveBeenNthCalledWith(3, `${externalDeviceBffPath}/tcp-check`, { endpoint: '192.168.1.20:5556' })
    expect(onRegistered).not.toHaveBeenCalled()
  })

  it('keeps the QR code when a discovery request fails and lets the operator retry it', async () => {
    const message = 'External ADB is unavailable. Check the broker and try again.'
    vi.mocked(sendBff)
      .mockRejectedValueOnce(
        new ActionResultError({ code: 'upstream_unavailable', message, status: 503, requestId: 'test' })
      )
      .mockResolvedValueOnce({ status: 'waiting' })
    render(
      <ExternalDeviceRegistrationDialog
        open
        canConnect
        canEnrollUsb={false}
        onClose={vi.fn()}
        onRegistered={vi.fn()}
      />
    )
    expect(await screen.findByText(message)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Retry discovery' }))
    expect(await screen.findByText(/Waiting for the phone/)).toBeVisible()
    expect(vi.mocked(sendBff).mock.calls[1][1]).toEqual(vi.mocked(sendBff).mock.calls[0][1])
  })

  it('fills the connection target after a QR scan', async () => {
    vi.mocked(sendBff).mockResolvedValueOnce({
      status: 'paired',
      pairingEndpoint: '192.168.1.18:40000',
      connectionEndpoint: '192.168.1.18:38115'
    })
    render(
      <ExternalDeviceRegistrationDialog
        open
        canConnect
        canEnrollUsb={false}
        onClose={vi.fn()}
        onRegistered={vi.fn()}
      />
    )
    expect(await screen.findByText('Paired with 192.168.1.18:38115.')).toBeVisible()
    expect(screen.queryByRole('spinbutton', { name: /TCP port/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Edit address' }))
    const [path, body] = vi.mocked(sendBff).mock.calls[0]
    expect(path).toBe(externalDeviceBffPath + '/wireless-pair')
    expect(body).toHaveProperty('method', 'qr')
    expect(body).toHaveProperty('service', expect.stringMatching(/^studio-[a-f0-9]{24}$/))
    expect(body).toHaveProperty('password', expect.stringMatching(/^[a-f0-9]{32}$/))
    expect(screen.getByRole('textbox', { name: /IP address/ })).toHaveValue('192.168.1.18')
    expect(screen.getByRole('spinbutton', { name: /TCP port/ })).toHaveValue(38115)
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeVisible()
  })

  it('keeps pairing and connection ports separate without discovery', async () => {
    vi.mocked(sendBff)
      .mockResolvedValueOnce({ status: 'waiting' })
      .mockResolvedValueOnce({ status: 'paired', pairingEndpoint: '192.168.1.18:40123' })
    render(
      <ExternalDeviceRegistrationDialog
        open
        canConnect
        canEnrollUsb={false}
        onClose={vi.fn()}
        onRegistered={vi.fn()}
      />
    )
    expect(await screen.findByText(/Waiting for the phone/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Pairing code' }))
    fireEvent.change(screen.getByLabelText('Pairing IP address'), { target: { value: '192.168.1.18' } })
    fireEvent.change(screen.getByLabelText('Pairing port'), { target: { value: '40123' } })
    fireEvent.change(screen.getByLabelText('Android pairing code'), { target: { value: '001234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pair device' }))
    expect(await screen.findByText(/Enter the connection port/)).toBeVisible()
    expect(screen.getByRole('spinbutton', { name: /TCP port/ })).toHaveValue(null)
  })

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

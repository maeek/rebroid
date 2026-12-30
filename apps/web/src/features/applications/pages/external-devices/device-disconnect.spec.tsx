import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { withBusyMachines } from '@/shared/testing/busy-machines-wrapper'
import { DeviceDisconnectButton, DeviceDisconnectProvider } from './device-disconnect'
import type { BusyMachine } from '@/shared/contracts/busy-machine'

vi.mock('@/lib/http/bff', () => ({ getBff: () => new Promise(() => undefined), sendBff: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const held: BusyMachine = { targetKind: 'external', targetDeviceId: 'phone', run: null }
const show = (busy: BusyMachine[]) => {
  render(
    <DeviceDisconnectProvider deviceId='phone'>
      <DeviceDisconnectButton />
    </DeviceDisconnectProvider>,
    { wrapper: withBusyMachines(busy) }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
}

beforeEach(() => vi.mocked(sendBff).mockReset())

it('disconnects at once', async () => {
  show([])
  await waitFor(() => expect(sendBff).toHaveBeenCalledOnce())
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('asks first while a run uses the device', async () => {
  show([held])
  expect(sendBff).not.toHaveBeenCalled()
  const dialog = screen.getByRole('dialog', { name: 'Disconnect this device?' })
  expect(dialog).toHaveTextContent('An automation of another account is running here.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }))
  await waitFor(() => expect(sendBff).toHaveBeenCalledWith(`${externalDeviceBffPath}/phone`, { action: 'disconnect' }))
})

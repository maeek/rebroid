import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetRememberedExternalDevicesAction } from '@/server/orchestrator/external-devices/broker-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { RememberedDevicesGrid } from './remembered-devices-grid'
import type { ExternalDevice } from '@/shared/contracts/external-device'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({
  forgetRememberedExternalDevicesAction: vi.fn()
}))

const device = (id: string, name: string, ownerUserId: string, rememberedUntil: string | null): ExternalDevice => ({
  kind: 'external',
  id,
  name,
  ownerUserId,
  transport: 'tcp',
  connection: { state: 'disconnected', failure: null, attemptId: null, attachmentId: null, observedAt: null },
  createdAt: '2026-12-01T10:00:00.000Z',
  remembered: true,
  rememberedUntil,
  unattendedConnect: false
})

const devices = [
  device('pixel', 'Pixel 9', 'alice', '2027-01-10T10:00:00.000Z'),
  device('galaxy', 'Galaxy S25', 'bob', null),
  device('tablet', 'Tab S10', 'alice', null)
]
const owners = [
  { id: 'alice', name: 'Alice' },
  { id: 'bob', name: 'Bob' }
]
const forget = vi.mocked(forgetRememberedExternalDevicesAction)

const rowFor = (name: string) => {
  const row = screen.getAllByRole('row').find(item => within(item).queryByText(name))
  if (!row) throw new Error(`No row for ${name}`)
  return row
}

describe('remembered devices of every account', () => {
  beforeEach(() => forget.mockReset())

  it('shows each device with its owner', () => {
    render(
      <RememberedDevicesGrid
        devices={devices}
        owners={owners}
      />
    )
    expect(within(rowFor('Pixel 9')).getByText('Alice')).toBeInTheDocument()
    expect(within(rowFor('Galaxy S25')).getByText('Bob')).toBeInTheDocument()
    expect(within(rowFor('Galaxy S25')).getByText('Until forgotten')).toBeInTheDocument()
  })

  it('lists devices by name, and those without an end date after every date', () => {
    render(
      <RememberedDevicesGrid
        devices={[...devices, device('moto', 'Moto 10', 'bob', '2027-01-02T10:00:00.000Z')]}
        owners={owners}
      />
    )
    const names = () =>
      screen
        .getAllByRole('row')
        .filter(row => row.hasAttribute('data-grid-row-index'))
        .map(row => /Pixel 9|Galaxy S25|Tab S10|Moto 10/.exec(row.textContent ?? '')?.[0])
    expect(names()).toEqual(['Galaxy S25', 'Moto 10', 'Pixel 9', 'Tab S10'])

    const until = screen.getByRole('button', { name: 'Remembered until' })
    fireEvent.click(until)
    expect(names()).toEqual(['Moto 10', 'Pixel 9', 'Galaxy S25', 'Tab S10'])
    fireEvent.click(until)
    expect(names()).toEqual(['Galaxy S25', 'Tab S10', 'Pixel 9', 'Moto 10'])
  })

  it('stops remembering the selected devices after confirmation', async () => {
    forget.mockResolvedValue(actionOk(['pixel', 'galaxy']))
    render(
      <RememberedDevicesGrid
        devices={devices}
        owners={owners}
      />
    )
    fireEvent.click(within(rowFor('Pixel 9')).getByRole('checkbox', { name: 'Select row' }))
    fireEvent.click(within(rowFor('Galaxy S25')).getByRole('checkbox', { name: 'Select row' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop remembering (2)' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Stop remembering 2 devices?')).toBeVisible()
    expect(
      within(within(dialog).getByRole('list', { name: 'Devices to forget' })).getAllByRole('listitem')
    ).toHaveLength(2)
    expect(forget).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop remembering 2 devices' }))

    await waitFor(() => expect(screen.queryByText('Pixel 9')).not.toBeInTheDocument())
    expect(forget).toHaveBeenCalledWith({ ids: ['galaxy', 'pixel'] })
    expect(screen.queryByText('Galaxy S25')).not.toBeInTheDocument()
    expect(rowFor('Tab S10')).toBeInTheDocument()
  })

  it('keeps the dialog open with the reason when forgetting fails', async () => {
    forget.mockResolvedValue({ ...actionError({ message: 'Platform administrator required.' }), requestId: 'req-9' })
    render(
      <RememberedDevicesGrid
        devices={devices}
        owners={owners}
      />
    )
    fireEvent.click(within(rowFor('Tab S10')).getByRole('button', { name: 'Stop remembering Tab S10' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop remembering' }))

    expect(await within(dialog).findByText(/Platform administrator required\. Reference req-9\./)).toBeVisible()
    expect(forget).toHaveBeenCalledWith({ ids: ['tablet'] })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(rowFor('Tab S10')).toBeInTheDocument()
  })

  it('says when the list could not be read', () => {
    render(
      <RememberedDevicesGrid
        devices={null}
        owners={owners}
      />
    )
    expect(screen.getByText('Remembered devices unavailable')).toBeVisible()
  })
})

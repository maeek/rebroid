import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { updateExternalDeviceTrustPolicyAction } from '@/server/orchestrator/external-devices/broker-actions'
import { RememberedDevicesSection } from './remembered-devices-section'

vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({
  updateExternalDeviceTrustPolicyAction: vi.fn()
}))

const updatePolicy = vi.mocked(updateExternalDeviceTrustPolicyAction)

beforeEach(() => {
  updatePolicy.mockReset()
})

it('asks before turning remembered devices off', async () => {
  updatePolicy.mockResolvedValue({ ok: true, requestId: 'trust-off', data: { enabled: false, days: 30 } })
  render(<RememberedDevicesSection initialPolicy={{ enabled: true, days: 30 }} />)
  const toggle = screen.getByRole('switch', { name: 'Allow remembered devices' })
  expect(toggle).toBeChecked()

  fireEvent.click(toggle)
  const dialog = await screen.findByRole('dialog', { name: 'Turn off remembered devices?' })
  expect(updatePolicy).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }))

  expect(updatePolicy).toHaveBeenCalledWith({ enabled: false, days: 30 })
  await vi.waitFor(() => expect(toggle).not.toBeChecked())
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})

it('turns remembered devices on without a confirmation and reports failures', async () => {
  updatePolicy.mockResolvedValue({
    ok: false,
    requestId: 'trust-failed',
    error: { code: 'upstream_unavailable', message: 'Could not save.', requestId: 'trust-failed' }
  })
  render(
    <>
      <RememberedDevicesSection initialPolicy={{ enabled: false, days: null }} />
      <Toaster />
    </>
  )
  fireEvent.click(screen.getByRole('switch', { name: 'Allow remembered devices' }))

  expect(updatePolicy).toHaveBeenCalledWith({ enabled: true, days: null })
  const failure = await screen.findByTestId('toast-danger')
  expect(failure).toHaveTextContent('Could not save.')
  expect(failure).toHaveTextContent('Reference: trust-failed')
  expect(screen.getByRole('switch', { name: 'Allow remembered devices' })).not.toBeChecked()
})

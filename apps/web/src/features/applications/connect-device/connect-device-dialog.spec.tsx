import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { ConnectDeviceLink, connectDeviceHref } from '@/shared/ui/device-frame/connect-device-link'
import { ConnectDeviceProvider } from './connect-device-dialog'

const { push, replace, toast } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), toast: vi.fn() }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace }), usePathname: () => '/machines' }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast }))
vi.mock('@/server/orchestrator/external-devices/broker-actions', () => ({ allowExternalDeviceAddressAction: vi.fn() }))

const access = {
  availability: { enabled: true, status: 'available', usb: 'unconfigured' },
  canEnroll: true,
  canConnect: true,
  administrator: false
}

const renderLink = () =>
  render(
    <ConnectDeviceProvider>
      <ConnectDeviceLink>Connect a phone</ConnectDeviceLink>
    </ConnectDeviceProvider>
  )

describe('connect device dialog', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    window.history.replaceState(null, '', '/machines')
  })

  it('opens over the current page instead of navigating', async () => {
    vi.mocked(getBff).mockResolvedValue(access)
    renderLink()
    const link = screen.getByRole('link', { name: 'Connect a phone' })
    expect(link).toHaveAttribute('href', connectDeviceHref)
    fireEvent.click(link)
    expect(await screen.findByRole('dialog', { name: 'Connect existing device' })).toBeVisible()
    expect(getBff).toHaveBeenCalledWith(externalDeviceBffPath)
    expect(push).not.toHaveBeenCalled()
  })

  it('explains why connecting is unavailable instead of opening an unusable dialog', async () => {
    vi.mocked(getBff).mockResolvedValue({ ...access, availability: { enabled: false, status: 'disabled' } })
    renderLink()
    fireEvent.click(screen.getByRole('link', { name: 'Connect a phone' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning' })))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens from a connect link in the address and removes it', async () => {
    window.history.replaceState(null, '', '/machines?connect=external&view=list')
    vi.mocked(getBff).mockResolvedValue(access)
    renderLink()
    expect(await screen.findByRole('dialog', { name: 'Connect existing device' })).toBeVisible()
    expect(replace).toHaveBeenCalledWith('/machines?view=list', { scroll: false })
  })

  it('stays an ordinary link outside the protected shell', () => {
    render(<ConnectDeviceLink>Connect a phone</ConnectDeviceLink>)
    const link = screen.getByRole('link', { name: 'Connect a phone' })
    expect(fireEvent.click(link)).toBe(true)
    expect(getBff).not.toHaveBeenCalled()
  })
})

import { StrictMode, type ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render as renderView, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { externalDeviceBffPath, type ExternalDevice } from '@/shared/contracts/external-device'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { DeviceDetailShell, DeviceSectionLoading } from './device-detail-layout'
import { ExternalDeviceDetailRouteLoading } from './device-detail-route-loading'
import { ExternalDetailConnection } from './device-detail-tools'
import { ExternalDevicesLoading, ExternalDevicesPage } from './page-client'
import type { ExternalDeviceView } from '@/shared/model/applications/external-device-links'

vi.mock('@/hooks/use-desktop-viewport', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-desktop-viewport')>()),
  useDesktopViewport: () => true
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn(), getBff: vi.fn() }))
const render = (view: ReactElement) => {
  const client = new QueryClient()
  return renderView(view, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  })
}
const { replace, searchParams } = vi.hoisted(() => ({ replace: vi.fn(), searchParams: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), replace }),
  useSearchParams: () => searchParams
}))

const attemptId = '66b62508-65d0-4cdc-a5c0-4a4352909430'
const disconnected: ExternalDevice['connection'] = {
  state: 'disconnected',
  attemptId: null,
  attachmentId: null,
  observedAt: null,
  failure: null
}
const vm: ExternalDevice = {
  id: '303ea61a-93cd-4af0-810d-142b1fae3335',
  kind: 'external',
  name: 'Android VM',
  ownerUserId: 'owner',
  transport: 'tcp',
  connection: disconnected,
  createdAt: '2026-11-24T12:00:00.000Z'
}
const path = `${externalDeviceBffPath}/${vm.id}`

describe('external devices console', () => {
  it('reserves the device row while the inventory loads', () => {
    render(<ExternalDevicesLoading />)
    const gallery = screen.getByRole('region', { name: 'Registered devices', busy: true })
    expect(within(gallery).getAllByRole('listitem', { hidden: true })).toHaveLength(3)
    expect(within(gallery).queryByRole('list')).toBeNull()
    expect(within(gallery).queryByRole('link')).toBeNull()
    expect(screen.queryByText('No external devices yet')).toBeNull()
  })

  it('keeps the requested Connection layout neutral until the device state is known', () => {
    searchParams.set('view', 'connection')
    try {
      render(<ExternalDeviceDetailRouteLoading />)
      const setup = screen.getByRole('region', { name: 'Device connection setup', busy: true })
      const progress = within(setup).getByRole('list', { name: 'Device setup progress' })
      expect(within(progress).getAllByRole('listitem')).toHaveLength(3)
      expect(within(progress).queryByRole('listitem', { current: 'step' })).toBeNull()
      expect(within(setup).queryByRole('link')).toBeNull()
      expect(within(setup).queryByRole('button')).toBeNull()
      expect(screen.queryByRole('heading', { name: 'Device details' })).toBeNull()
    } finally {
      searchParams.delete('view')
    }
  })

  it.each<{ views: ExternalDeviceView[]; target: ExternalDeviceView }>([
    { views: ['overview', 'connection', 'activity', 'diagnostics', 'workflows', 'ai-agent'], target: 'ai-agent' },
    { views: ['overview', 'connection'], target: 'connection' }
  ])('keeps the available section links during $target loading', ({ views, target }) => {
    const shell = (view: ExternalDeviceView) => (
      <DeviceDetailShell
        device={vm}
        views={views}
        view={view}
      >
        <DeviceSectionLoading view={view} />
      </DeviceDetailShell>
    )
    const { rerender } = render(shell('overview'))
    const navigation = screen.getByRole('navigation', { name: 'Device sections' })
    const links = within(navigation).getAllByRole('link')
    rerender(shell(target))
    expect(links).toHaveLength(views.length)
    expect(within(navigation).getAllByRole('link')).toEqual(links)
    expect(within(navigation).getByRole('link', { current: 'page' })).toHaveAttribute(
      'href',
      expect.stringContaining(target)
    )
  })

  it('opens registration from the header and empty state on the inventory page', async () => {
    render(
      <ExternalDevicesPage
        initialDevices={[]}
        availability={{ enabled: true, status: 'available', usb: 'not_configured' }}
        administrator
        canEnroll
        canConnect
        userId='owner'
      />
    )
    const headerAction = within(screen.getByRole('banner')).getByRole('button', { name: inventoryLabels.enroll })
    const emptyStateAction = within(screen.getByRole('status')).getByRole('button', { name: inventoryLabels.enroll })

    fireEvent.click(headerAction)
    const dialog = await screen.findByRole('dialog', { name: inventoryLabels.enroll })
    expect(within(dialog).queryByRole('radio', { name: 'USB' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: 'Wireless pairing' })).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enter TCP address manually' }))
    expect(within(dialog).getByRole('textbox', { name: /IP address/ })).toBeVisible()
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: /TCP port/ }), { target: { value: '5556' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: inventoryLabels.enroll })).toBeNull())
    fireEvent.click(emptyStateAction)
    const reopened = within(await screen.findByRole('dialog', { name: inventoryLabels.enroll }))
    fireEvent.click(reopened.getByRole('button', { name: 'Enter TCP address manually' }))
    expect(reopened.getByRole('spinbutton', { name: /TCP port/ })).toHaveValue(5555)
  })

  it('takes a successful registration from the sidebar route to Connection', async () => {
    vi.mocked(sendBff).mockResolvedValueOnce({ status: 'waiting' }).mockResolvedValueOnce(vm)
    render(
      <ExternalDevicesPage
        initialDevices={[]}
        availability={{ enabled: true, status: 'available' }}
        administrator={false}
        canEnroll
        canConnect
        userId='owner'
        openRegistration
      />
    )
    const dialog = within(await screen.findByRole('dialog', { name: inventoryLabels.enroll }))
    fireEvent.click(dialog.getByRole('button', { name: 'Enter TCP address manually' }))
    fireEvent.change(dialog.getByRole('textbox', { name: /IP address/ }), { target: { value: '192.168.1.20' } })
    fireEvent.change(dialog.getByRole('spinbutton', { name: /TCP port/ }), { target: { value: '5555' } })
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: vm.name } })
    fireEvent.click(dialog.getByRole('button', { name: inventoryLabels.enroll }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/devices/external/${vm.id}?view=connection`))
  })
  it('loads visible owned previews and releases them when they leave the row', async () => {
    const ready = { ...vm, connection: { ...disconnected, state: 'ready' as const, attachmentId: attemptId } }
    const other = { ...ready, id: 'other', ownerUserId: 'other', name: 'Other phone' }
    let reportVisibility!: (entries: Partial<IntersectionObserverEntry>[]) => void
    const observe = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof reportVisibility) {
          reportVisibility = callback
        }
        observe = observe
        disconnect = vi.fn()
      }
    )
    try {
      vi.mocked(sendBff).mockClear().mockResolvedValue({ pngBase64: 'test-image' })
      render(
        <ExternalDevicesPage
          initialDevices={[ready, other]}
          availability={{ enabled: true, status: 'available' }}
          administrator
          canEnroll
          canConnect
          canPreview
          userId='owner'
        />
      )
      const link = screen.getByRole('link', { name: `Open live screen — ${vm.name}` })
      expect(link).toHaveAttribute('href', `/devices/external/${vm.id}?attachment=${attemptId}`)
      expect(link).toHaveAccessibleDescription('Verified and connected')
      expect(screen.getByRole('link', { name: `Connection details — ${vm.name}` })).toHaveAttribute(
        'href',
        `/devices/external/${vm.id}?view=connection`
      )
      expect(screen.queryByRole('link', { name: 'Open live screen — Other phone' })).toBeNull()
      expect(observe.mock.calls).toEqual([[link]])
      act(() => reportVisibility([{ isIntersecting: true }]))
      expect(await screen.findByRole('img', { name: 'Screen preview of Android VM' })).toBeVisible()
      expect(sendBff).toHaveBeenCalledWith(
        path,
        { action: 'screenshot', attachmentId: attemptId },
        'POST',
        expect.any(AbortSignal)
      )
      act(() => reportVisibility([{ isIntersecting: false }]))
      expect(screen.queryByRole('img', { name: /Screen preview/ })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Next device' })).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('filters devices by name and opens a verified screen without screenshot permission', async () => {
    const devices = Array.from({ length: 20 }, (_, i) => ({
      ...vm,
      id: 'device-' + i,
      name: 'Lab phone ' + String(i + 1).padStart(2, '0'),
      connection: { ...disconnected, state: 'ready' as const, attachmentId: attemptId }
    }))
    render(
      <ExternalDevicesPage
        initialDevices={devices}
        availability={{ enabled: true, status: 'available' }}
        administrator={false}
        canEnroll={false}
        canConnect
        userId='owner'
      />
    )
    const filterBy = async (text: string) => {
      fireEvent.click(screen.getByRole('button', { name: /^Filters/ }))
      const sheet = within(screen.getByRole('dialog'))
      fireEvent.change(sheet.getByRole('searchbox', { name: 'Search devices by name' }), { target: { value: text } })
      fireEvent.click(sheet.getByRole('button', { name: 'Done' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    await filterBy('PHONE 20')
    expect(screen.getByRole('link', { name: 'Open live screen — Lab phone 20' })).toHaveAttribute(
      'href',
      `/devices/external/device-19?attachment=${attemptId}`
    )
    expect(screen.queryByRole('link', { name: /Lab phone 01/ })).toBeNull()
    await filterBy('missing')
    expect(screen.getByRole('status')).toHaveTextContent('No devices match this search.')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Contains text filter' }))
    expect(screen.getByRole('link', { name: 'Open live screen — Lab phone 01' })).toBeVisible()
  })

  it('replaces a stale viewer link when refreshed inventory reports a disconnection', () => {
    const props = {
      availability: { enabled: true, status: 'available' as const },
      administrator: false,
      canEnroll: true,
      canConnect: true,
      userId: 'owner'
    }
    const { rerender } = render(
      <ExternalDevicesPage
        {...props}
        initialDevices={[{ ...vm, connection: { ...disconnected, state: 'ready', attachmentId: attemptId } }]}
      />
    )
    expect(screen.getByRole('link', { name: `Open live screen — ${vm.name}` })).toBeVisible()
    rerender(
      <ExternalDevicesPage
        {...props}
        initialDevices={[vm]}
      />
    )
    expect(screen.queryByRole('link', { name: /Open live screen/ })).toBeNull()
    expect(screen.getByRole('link', { name: `Connect… — ${vm.name}` })).toHaveAttribute(
      'href',
      `/devices/external/${vm.id}?view=connection`
    )
  })

  it('keeps enrollment-only users in connection details', () => {
    render(
      <ExternalDevicesPage
        initialDevices={[{ ...vm, connection: { ...disconnected, state: 'ready', attachmentId: attemptId } }]}
        availability={{ enabled: true, status: 'available' }}
        administrator={false}
        canEnroll
        canConnect={false}
        userId='owner'
      />
    )
    expect(screen.queryByRole('link', { name: /Open live screen/ })).toBeNull()
    expect(screen.getByRole('link', { name: `Connection details — ${vm.name}` })).toHaveAccessibleDescription(
      'Verified and connected'
    )
  })

  it.each([
    ['not_configured', 'ADB broker is not configured'],
    ['feature_disabled', 'External devices are turned off'],
    ['broker_unavailable', 'ADB broker is unavailable']
  ] as const)('shows the %s reason before the inventory', (status, message) => {
    render(
      <ExternalDevicesPage
        initialDevices={[vm]}
        availability={{ enabled: false, status }}
        administrator
        canEnroll
        canConnect
        userId='owner'
      />
    )
    expect(screen.getByText(message)).toBeVisible()
    expect(screen.queryByRole('button', { name: inventoryLabels.enroll })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Forget device…' })).toBeNull()
    expect(screen.getByRole('link', { name: `Connection details — ${vm.name}` })).toBeVisible()
  })

  it.each(['offline', 'disconnected'] as const)(
    'shows a failed %s connect next to the retry and keeps the address editable',
    async state => {
      render(
        <ExternalDetailConnection
          initial={vm}
          enabled
          canEnroll
          canUse
          owned
        />
      )
      fireEvent.click(screen.getByRole('button', { name: 'Use a new address or port' }))
      const address = screen.getByRole('textbox', { name: 'Current IP address and connection port' })
      fireEvent.change(address, { target: { value: '192.168.1.20:38115' } })
      vi.mocked(sendBff).mockResolvedValueOnce({
        ...vm,
        connection: { ...disconnected, state, attemptId, failure: state === 'offline' ? 'transport_unavailable' : null }
      })
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Could not connect to the device')
      expect(alert).toHaveTextContent(/address and port/)
      expect(address).toHaveValue('192.168.1.20:38115')
      vi.mocked(sendBff).mockResolvedValueOnce({
        ...vm,
        connection: { ...disconnected, state: 'awaiting_verification', attemptId }
      })
      vi.mocked(sendBff).mockResolvedValueOnce({
        ...vm,
        connection: { ...disconnected, state: 'awaiting_verification', attemptId }
      })
      fireEvent.click(screen.getByRole('button', { name: 'Retry connection' }))
      expect(await screen.findByRole('heading', { name: 'Verify your phone' })).toBeVisible()
      expect(screen.queryByRole('alert')).toBeNull()
    }
  )

  it('reports a rejected Connect request and keeps retry available', async () => {
    render(
      <ExternalDetailConnection
        initial={vm}
        enabled
        canEnroll
        canUse
        owned
      />
    )
    vi.mocked(sendBff).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server.')
    expect(screen.getByRole('button', { name: 'Retry connection' })).toBeEnabled()
  })

  it('shows a compact connected notice when the workspace already displays this attachment', () => {
    render(
      <ExternalDetailConnection
        initial={{ ...vm, connection: { ...disconnected, state: 'ready', attachmentId: 'live' } }}
        viewerAttachmentId='live'
        enabled
        canEnroll
        canUse
        owned
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Android VM is connected')
    expect(screen.getByRole('button', { name: 'Check connection' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Device setup progress' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Open live screen' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Device actions' })).toBeEnabled()
  })

  it('opens the verified viewer after a Shell code when notification delivery is unconfirmed', async () => {
    const waiting = { ...vm, connection: { ...disconnected, state: 'awaiting_verification' as const, attemptId } }
    vi.mocked(sendBff).mockRejectedValueOnce(new Error('Lost acknowledgement'))
    render(
      <StrictMode>
        <ExternalDetailConnection
          initial={waiting}
          enabled
          canEnroll
          canUse
          owned
        />
      </StrictMode>
    )
    const input = screen.getByRole('textbox', { name: 'Verification code' })
    const progress = screen.getByRole('list', { name: 'Device setup progress' })
    expect(within(progress).getByRole('listitem', { current: 'step' })).toHaveTextContent('Verify')
    expect(input).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Open live screen' })).toBeNull()
    expect(
      vi.mocked(sendBff).mock.calls.filter(([, body]) => (body as { proof?: string }).proof === 'phone_code')
    ).toHaveLength(1)
    expect(await screen.findByText(/Delivery could not be confirmed/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Resend code' })).toBeEnabled()
    expect(input).toHaveFocus()
    vi.mocked(sendBff).mockResolvedValueOnce({
      ...waiting,
      connection: { ...waiting.connection, state: 'ready', attachmentId: 'verified-attachment' }
    })
    fireEvent.change(input, { target: { value: '001234' } })
    expect(sendBff).toHaveBeenLastCalledWith(path, { action: 'verify', proof: 'phone_code', attemptId, code: '001234' })
    expect(await screen.findByRole('link', { name: 'Open live screen' })).toHaveAttribute(
      'href',
      `/devices/external/${vm.id}?attachment=verified-attachment`
    )
    expect(screen.queryByRole('list', { name: 'Device setup progress' })).toBeNull()
  })

  it('checks a pasted code once after delivery and lets the operator correct a rejected code', async () => {
    const waiting = { ...vm, connection: { ...disconnected, state: 'awaiting_verification' as const, attemptId } }
    const notification = Promise.withResolvers<ExternalDevice>()
    vi.mocked(sendBff)
      .mockReturnValueOnce(notification.promise)
      .mockRejectedValueOnce(
        new ActionResultError({ code: 'conflict', status: 409, message: 'Conflict', requestId: 'test' })
      )
      .mockResolvedValueOnce(waiting)
    render(
      <ExternalDetailConnection
        initial={waiting}
        enabled
        canEnroll
        canUse
        owned
      />
    )
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Verification code' })
    fireEvent.paste(input, { clipboardData: { getData: () => '010 203' } })
    expect(input).toHaveValue('010203')
    expect(sendBff).toHaveBeenCalledTimes(1)
    await act(async () => {
      notification.resolve(waiting)
      await notification.promise
    })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(6)
    expect(sendBff).toHaveBeenNthCalledWith(2, path, {
      action: 'verify',
      attemptId,
      proof: 'phone_code',
      code: '010203'
    })
    vi.mocked(sendBff).mockResolvedValueOnce(waiting)
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled())
    expect(sendBff).toHaveBeenCalledTimes(4)
    vi.mocked(sendBff).mockResolvedValueOnce({
      ...vm,
      connection: { ...waiting.connection, state: 'ready', attachmentId: 'verified' }
    })
    fireEvent.change(input, { target: { value: '010204' } })
    expect(await screen.findByRole('link', { name: 'Open live screen' })).toBeVisible()
    expect(sendBff).toHaveBeenCalledTimes(5)
  })

  it('verifies a TCP connection and forgets its registration after disconnecting', async () => {
    const waiting = { ...disconnected, state: 'awaiting_verification', attemptId }
    vi.mocked(sendBff)
      .mockResolvedValueOnce({ ...vm, connection: waiting })
      .mockResolvedValueOnce({ ...vm, connection: waiting })
      .mockResolvedValueOnce({ challenge: 'one-time-challenge', fingerprint: null, androidPromptObserved: false })
      .mockResolvedValueOnce({ ...vm, connection: { ...waiting, state: 'ready', attachmentId: 'new-attachment' } })
      .mockResolvedValueOnce(vm)
      .mockResolvedValueOnce({ id: vm.id })

    render(
      <ExternalDetailConnection
        initial={vm}
        enabled
        canEnroll
        canUse
        owned
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await screen.findByText('Notification sent.')
    fireEvent.click(await screen.findByText('Other verification methods'))
    fireEvent.click(screen.getByRole('button', { name: 'Show VM or Android prompt instructions' }))
    expect(await screen.findByText('one-time-challenge')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Verify VM challenge' }))
    expect(await screen.findByText('Android VM is connected')).toBeVisible()
    expect(sendBff).toHaveBeenCalledWith(path, { action: 'verify', attemptId, proof: 'challenge' })

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Device actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Forget device…' }))
    const confirmation = await screen.findByRole('dialog', { name: 'Forget device' })
    expect(within(confirmation).getByText(/Remove Android VM from Rebroid/)).toBeVisible()
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Forget device' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/devices'))
    expect(sendBff).toHaveBeenLastCalledWith(path, { action: 'forget' })
  })
})

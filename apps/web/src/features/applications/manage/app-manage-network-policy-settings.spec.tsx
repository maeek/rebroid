import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  applyNetworkPolicyAction,
  updateNetworkPolicyAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { applicationPreview } from '@/shared/testing/application-preview'
import { AppManageNetworkPolicySettings, AppNetworkPolicySettingsLoading } from './app-manage-network-policy-settings'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/configuration/network-policy-actions', () => ({
  applyNetworkPolicyAction: vi.fn(),
  updateNetworkPolicyAction: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const updateWithDestinations = (allowCidrs: string[]) => ({
  ...applicationPreview,
  network: { ...applicationPreview.network, policy: { ...applicationPreview.network.policy, allowCidrs } }
})

const renderSettings = () => {
  const onUpdated = vi.fn()
  render(
    <AppManageNetworkPolicySettings
      app={mapAndroidApplicationToAppDefinition(applicationPreview)}
      canUseInternet
      onUpdated={onUpdated}
    />
  )
  return { onUpdated }
}

const addDestination = (value: string) => {
  const input = screen.getByRole('textbox', { name: 'Add IPv4 destination' })
  fireEvent.change(input, { target: { value } })
  fireEvent.keyDown(input, { key: 'Enter' })
}

const listedDestinations = () =>
  within(screen.getByRole('list', { name: 'Allowed destinations' }))
    .queryAllByRole('button', { name: /^Remove / })
    .map(button => button.getAttribute('aria-label')?.replace('Remove ', ''))

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

describe('App network policy settings', () => {
  beforeEach(() => vi.resetAllMocks())

  it('adds destinations to the list and saves them from the changes bar', async () => {
    const cidrs = ['10.0.0.0/24', '192.0.2.10/32']
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(actionOk(updateWithDestinations(cidrs)))
    const { onUpdated } = renderSettings()
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
    expect(screen.getByText('On next start')).toBeVisible()
    expect(screen.getByRole('radio', { name: /Approved destinations only/ })).toBeChecked()
    expect(listedDestinations()).toEqual(['10.0.0.0/24'])

    addDestination('192.0.2.10')
    expect(listedDestinations()).toEqual(cidrs)
    expect(screen.getByText('Single address')).toBeVisible()
    save()

    await waitFor(() =>
      expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ networkPolicyAllowCidrs: cidrs }))
    )
    expect(updateNetworkPolicyAction).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, {
      networkPolicyAllowCidrs: cidrs
    })
    expect(applyNetworkPolicyAction).not.toHaveBeenCalled()
    // The save button confirms inline and the timing badge stays visible, so no toast repeats them.
    expect(toast).not.toHaveBeenCalled()
    expect(screen.getByText('On next start')).toBeVisible()
  })

  it('replaces the destinations from text and saves them with the page', async () => {
    const cidrs = ['192.0.2.10/32', '10.1.0.0/16']
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(actionOk(updateWithDestinations(cidrs)))
    renderSettings()

    fireEvent.click(screen.getByRole('button', { name: 'Edit as text' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit allowed destinations' })
    const text = within(dialog).getByRole('textbox', { name: 'One range per line' })
    expect(text).toHaveValue('10.0.0.0/24')

    fireEvent.change(text, { target: { value: '192.0.2.10\n10.1.0.0/16/8' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use list' }))
    expect(await within(dialog).findByText(/Line 2: 10.1.0.0\/16\/8 is not an IPv4 address/)).toBeVisible()

    fireEvent.change(text, { target: { value: '192.0.2.10\n# office\n10.1.0.0/16' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use list' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(listedDestinations()).toEqual(cidrs)
    expect(updateNetworkPolicyAction).not.toHaveBeenCalled()
    save()

    await waitFor(() =>
      expect(updateNetworkPolicyAction).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, {
        networkPolicyAllowCidrs: cidrs
      })
    )
  })

  it('switches to internet-only access and keeps local exceptions editable', async () => {
    const internetOnly = {
      ...applicationPreview,
      network: {
        ...applicationPreview.network,
        policy: { ...applicationPreview.network.policy, allowInternet: true }
      }
    }
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(actionOk(internetOnly))
    const { onUpdated } = renderSettings()

    fireEvent.click(screen.getByRole('radio', { name: /Internet only/ }))
    expect(screen.getByRole('heading', { name: 'Allowed local destinations' })).toBeVisible()
    expect(listedDestinations()).toEqual(['10.0.0.0/24'])
    save()

    await waitFor(() =>
      expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ networkPolicyAllowInternet: true }))
    )
    expect(updateNetworkPolicyAction).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, {
      networkPolicyAllowInternet: true
    })
  })

  it('turns enforcement off for unrestricted access without touching the internet flag', async () => {
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(actionOk(applicationPreview))
    renderSettings()

    fireEvent.click(screen.getByRole('radio', { name: /Unrestricted/ }))
    expect(screen.queryByRole('list', { name: 'Allowed destinations' })).toBeNull()
    save()

    await waitFor(() =>
      expect(updateNetworkPolicyAction).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, {
        networkPolicyEnabled: false
      })
    )
  })

  it('clears the saved destinations when the list is emptied', async () => {
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(actionOk(updateWithDestinations([])))
    renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Remove 10.0.0.0/24' }))
    expect(screen.getByRole('textbox', { name: 'Add IPv4 destination' })).toHaveFocus()
    save()

    await waitFor(() =>
      expect(updateNetworkPolicyAction).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, {
        networkPolicyAllowCidrs: []
      })
    )
  })

  it('names an invalid destination and keeps the typed text', () => {
    renderSettings()
    addDestination('192.0.2.1, not-an-ip')

    const input = screen.getByRole('textbox', { name: 'Add IPv4 destination' })
    expect(input).toHaveAccessibleDescription(/not-an-ip is not an IPv4 address or CIDR range/)
    expect(input).toHaveValue('192.0.2.1, not-an-ip')
    expect(listedDestinations()).toEqual(['10.0.0.0/24'])
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull()
  })

  it('keeps a failed draft available for correction or retry', async () => {
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(
      actionError({ message: 'Wait for the app to finish starting.', code: 'conflict' }, 'net-123')
    )
    const { onUpdated } = renderSettings()
    addDestination('192.0.2.10')
    save()

    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ requestId: 'net-123', variant: 'danger' })
      )
    )
    expect(onUpdated).not.toHaveBeenCalled()
    expect(listedDestinations()).toEqual(['10.0.0.0/24', '192.0.2.10/32'])
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('distinguishes a saved policy from a failed live enforcement attempt', async () => {
    const cidrs = ['10.0.0.0/24', '192.0.2.10/32']
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(
      actionError({ message: 'The firewall is unavailable.', code: 'upstream_error' })
    )
    vi.mocked(getBff).mockResolvedValue(updateWithDestinations(cidrs))
    const { onUpdated } = renderSettings()
    addDestination('192.0.2.10')
    save()

    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          title: expect.stringContaining('Settings saved. Check firewall enforcement.') as string,
          variant: 'warning'
        })
      )
    )
    expect(getBff).toHaveBeenCalledWith(`/api/bff/devices/${applicationPreview.id}`)
    expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ networkPolicyAllowCidrs: cidrs }))
  })

  it('keeps the draft and exposes both request IDs when recovery also fails', async () => {
    vi.mocked(updateNetworkPolicyAction).mockResolvedValue(
      actionError({ message: 'The firewall is unavailable.', code: 'upstream_error' }, 'save-1')
    )
    vi.mocked(getBff).mockRejectedValue(
      new ActionResultError({
        message: 'The application is unavailable.',
        code: 'upstream_unavailable',
        requestId: 'read-2'
      })
    )
    renderSettings()
    addDestination('192.0.2.10')
    save()

    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          requestId: 'save-1',
          detail: expect.stringContaining('Request ID read-2') as string,
          variant: 'danger'
        })
      )
    )
    expect(listedDestinations()).toEqual(['10.0.0.0/24', '192.0.2.10/32'])
  })

  it('shows the Network settings shell without revealing an assumed outbound mode while loading', () => {
    render(
      <FormLoadingBoundary>
        <AppNetworkPolicySettingsLoading />
      </FormLoadingBoundary>
    )
    expect(screen.getByRole('heading', { name: 'Firewall enforcement' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Network access' })).toBeVisible()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })
})

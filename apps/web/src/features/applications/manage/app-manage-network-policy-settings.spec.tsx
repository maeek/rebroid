import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { updateNetworkPolicyAction } from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { applicationPreview } from '@/shared/testing/application-preview'
import { AppManageNetworkPolicySettings } from './app-manage-network-policy-settings'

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
})

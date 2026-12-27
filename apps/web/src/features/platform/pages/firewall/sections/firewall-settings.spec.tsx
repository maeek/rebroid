import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  applyNetworkPoliciesAction,
  reconcileNetworkPoliciesAction
} from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { actionOk, actionError } from '@/shared/actions/action-result'
import { applicationPreview } from '@/shared/testing/application-preview'
import { FirewallSettings } from './firewall-settings'

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh })
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/configuration/network-policy-actions', () => ({
  applyNetworkPoliciesAction: vi.fn(),
  reconcileNetworkPoliciesAction: vi.fn()
}))
const applications = [applicationPreview, { ...applicationPreview, id: 'reports', name: 'Reports worker' }]
beforeEach(() => {
  vi.resetAllMocks()
})

describe('Network policies workflow', () => {
  it('disables Sync all rules for an empty inventory', () => {
    render(<FirewallSettings initialApplications={[]} />)
    expect(screen.getByRole('button', { name: 'Sync all rules' })).toBeDisabled()
  })

  it('offers Sync all rules without selection and prevents repeated submission', async () => {
    let finish!: () => void
    vi.mocked(reconcileNetworkPoliciesAction).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = () => resolve({ reconciled: 2 })
        })
    )
    render(<FirewallSettings initialApplications={applications} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sync all rules' }))
    expect(screen.getByRole('button', { name: 'Syncing…' })).toBeDisabled()
    expect(reconcileNetworkPoliciesAction).toHaveBeenCalledOnce()
    await act(async () => {
      finish()
      await Promise.resolve()
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sync all rules' })).toBeEnabled())
    expect(refresh).toHaveBeenCalledOnce()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'success' }))
  })

  it('renders the latest route data after a refresh', () => {
    const { rerender } = render(<FirewallSettings initialApplications={[applicationPreview]} />)
    expect(screen.queryByRole('link', { name: 'Reports worker' })).toBeNull()
    rerender(<FirewallSettings initialApplications={applications} />)
    expect(screen.getByRole('link', { name: 'Reports worker' })).toBeVisible()
  })

  it('retains only failed policies for retry after a partial bulk failure', async () => {
    vi.mocked(applyNetworkPoliciesAction).mockResolvedValue(
      actionOk([actionOk(applicationPreview), actionError({ message: 'Unavailable', code: 'conflict' })])
    )
    render(
      <FirewallSettings initialApplications={[{ ...applicationPreview, ownerUsername: 'alice' }, applications[1]]} />
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sync 2 selected' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sync 1 selected' })).toBeEnabled())
    expect(screen.getByRole('link', { name: 'Inventory worker · alice' })).toBeVisible()
    expect(within(screen.getByRole('row', { name: /Inventory worker/ })).getByRole('checkbox')).not.toBeChecked()
    expect(within(screen.getByRole('row', { name: /Reports worker/ })).getByRole('checkbox')).toBeChecked()
    expect(applyNetworkPoliciesAction).toHaveBeenCalledExactlyOnceWith([applicationPreview.id, 'reports'])
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      variant: 'danger',
      title: 'Some firewall rules could not be confirmed',
      description: expect.stringMatching(/^1 succeeded, 1 failed\. .*Unavailable$/) as string
    })
    // The sync that worked refreshes the page itself.
    expect(refresh).not.toHaveBeenCalled()
  })

  it('syncs one device from its menu, whatever is selected', async () => {
    vi.mocked(applyNetworkPoliciesAction).mockResolvedValue(actionOk([actionOk(applications[1])]))
    render(<FirewallSettings initialApplications={applications} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.contextMenu(screen.getByRole('row', { name: /Reports worker/ }))
    expect(await screen.findByRole('menuitem', { name: 'Sync 2 selected' })).toBeVisible()
    expect(screen.getByRole('menuitem', { name: 'Edit outbound access' })).toHaveAttribute(
      'href',
      expect.stringContaining('/reports')
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sync rules' }))
    await waitFor(() => expect(applyNetworkPoliciesAction).toHaveBeenCalledExactlyOnceWith(['reports']))
  })

  it('rereads the page after a lost request, which may have applied rules', async () => {
    vi.mocked(applyNetworkPoliciesAction).mockRejectedValue(new Error('Offline'))
    render(<FirewallSettings initialApplications={applications} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sync 2 selected' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Sync 2 selected' })).toBeVisible()
  })

  it('says that the firewall has not confirmed a policy it gave no result for', async () => {
    const { status, network } = applicationPreview
    const unverified = {
      ...applicationPreview,
      status: { ...status, currentStatus: 'running' as const },
      network: { ...network, policy: { ...network.policy, result: null } }
    }
    vi.mocked(applyNetworkPoliciesAction).mockResolvedValue(actionOk([actionOk(unverified)]))
    render(<FirewallSettings initialApplications={[unverified]} />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sync 1 selected' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith({
        variant: 'danger',
        title: 'Some firewall rules could not be confirmed',
        description: 'The firewall has not confirmed the saved policy.'
      })
    )
  })

  it('keeps a failed policy selected when its new enforcement state falls outside the filter', async () => {
    const running = {
      ...applicationPreview,
      status: { ...applicationPreview.status, currentStatus: 'running' as const },
      network: { ...applicationPreview.network, policy: { ...applicationPreview.network.policy, result: null } }
    }
    const failed = {
      ...running,
      network: {
        ...running.network,
        policy: {
          ...running.network.policy,
          result: {
            status: 'error' as const,
            code: 'agent_unavailable' as const,
            message: 'Firewall unavailable',
            hint: null
          }
        }
      }
    }
    vi.mocked(applyNetworkPoliciesAction).mockResolvedValue(actionOk([actionOk(failed)]))
    render(<FirewallSettings initialApplications={[running, applications[1]]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const drawer = await screen.findByRole('dialog')
    fireEvent.click(within(drawer).getByRole('combobox', { name: 'Firewall enforcement' }))
    const unverified = await screen.findByRole('option', { name: 'Unverified' })
    fireEvent.pointerDown(unverified, { pointerType: 'mouse' })
    fireEvent.click(unverified)
    fireEvent.keyDown(drawer, { key: 'Escape' })
    await waitFor(() => expect(drawer).not.toBeVisible())
    expect(screen.queryByRole('link', { name: 'Reports worker' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sync 1 selected' }))

    expect(await screen.findByText('Needs attention')).toBeVisible()
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      variant: 'danger',
      title: 'Some firewall rules could not be confirmed',
      description: 'Firewall unavailable'
    })
    expect(refresh).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sync 1 selected' }))
    await waitFor(() => expect(applyNetworkPoliciesAction).toHaveBeenCalledTimes(2))
    expect(applyNetworkPoliciesAction).toHaveBeenLastCalledWith([running.id])
    expect(reconcileNetworkPoliciesAction).not.toHaveBeenCalled()
  })

  it('distinguishes identically named apps by username and links to their network editors', () => {
    render(
      <FirewallSettings
        initialApplications={[
          { ...applicationPreview, ownerUsername: 'alice' },
          { ...applicationPreview, id: 'other-app', ownerUserId: 'other-owner', ownerUsername: 'bob' }
        ]}
      />
    )
    expect(screen.getByRole('link', { name: 'Inventory worker · alice' })).toHaveAttribute(
      'href',
      '/machines/android/preview-app/network'
    )
    expect(screen.getByRole('link', { name: 'Inventory worker · bob' })).toHaveAttribute(
      'href',
      '/machines/android/other-app/network'
    )
    const row = within(screen.getByRole('row', { name: /Inventory worker · alice/ }))
    expect(row.getByText('· alice')).toBeVisible()
    expect(row.getByText('preview-app')).toBeVisible()
    expect(row.getByText('Approved destinations only')).toBeVisible()
    expect(row.getByText('On next start')).toBeVisible()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('orders the devices by name first, and by access and enforcement from the headers', () => {
    const { status, network } = applicationPreview
    const running = (id: string, name: string, policy: Partial<typeof network.policy>) => ({
      ...applicationPreview,
      id,
      name,
      status: { ...status, currentStatus: 'running' as const },
      network: { ...network, policy: { ...network.policy, ...policy } }
    })
    render(
      <FirewallSettings
        initialApplications={[
          running('b', 'Worker 10', {}),
          running('a', 'Worker 2', {
            enabled: false,
            result: { status: 'skipped', code: 'policy_disabled', message: '', hint: null }
          }),
          running('c', 'Worker 9', { result: { status: 'applied', code: 'applied', message: '', hint: null } })
        ]}
      />
    )
    const names = () => screen.getAllByRole('link', { name: /^Worker/ }).map(link => link.textContent)
    expect(names()).toEqual(['Worker 2', 'Worker 9', 'Worker 10'])
    fireEvent.click(screen.getByRole('button', { name: 'Outbound access' }))
    expect(names()).toEqual(['Worker 10', 'Worker 9', 'Worker 2'])
    fireEvent.click(screen.getByRole('button', { name: 'Firewall enforcement' }))
    expect(names()).toEqual(['Worker 9', 'Worker 2', 'Worker 10'])
  })

  it('retains real filter controls during loading', async () => {
    render(
      <FirewallSettings
        loading
        initialApplications={[]}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByRole('combobox', { name: 'Outbound access' })).toBeEnabled()
    expect(within(drawer).getByRole('combobox', { name: 'Runtime' })).toBeEnabled()
  })
})

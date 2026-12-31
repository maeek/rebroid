import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { applyNetworkPoliciesAction } from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { actionOk } from '@/shared/actions/action-result'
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
beforeEach(() => {
  vi.resetAllMocks()
})

describe('Network policies workflow', () => {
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
})

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { previewFeature } from '@/shared/testing/preview-features'
import { agentCommands, agentHost, connectedState, localHost } from './host-fixtures'
import { virtualMachineHostsQueryKey } from './host-model'
import { HostPageClient } from './host-page-client'
import { HostPageLoading } from './host-page-loading'
import { HostsPageClient } from './hosts-page-client'
import { HostsPageLoading } from './hosts-page-loading'

let path = '/admin/hosts'
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  useParams: () => ({ hostId: 'lab-1' }),
  usePathname: () => path,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/host-actions', () => ({
  acceptHostKeyAction: vi.fn(),
  createHostAction: vi.fn(),
  enrolHostAction: vi.fn(),
  reconnectHostAction: vi.fn(),
  reconnectHostsAction: vi.fn(),
  rekeyHostAction: vi.fn(),
  removeHostAction: vi.fn(),
  setHostsEnabledAction: vi.fn(),
  updateHostAction: vi.fn()
}))

const lab = agentHost('lab-1', connectedState, { name: 'Lab 1' })
const never = <T,>() => new Promise<T>(() => undefined)

let client: QueryClient
beforeEach(() => {
  client = new QueryClient()
  path = '/admin/hosts'
  vi.mocked(getBff).mockReturnValue(never())
})

const show = (page: ReactNode) =>
  render(
    <QueryClientProvider client={client}>
      <FeatureFlagsProvider
        manifest={{
          revision: 1,
          features: [
            previewFeature('feature.virtual-machines', 'virtual-machines'),
            previewFeature('feature.docker', 'docker')
          ]
        }}
      >
        {page}
      </FeatureFlagsProvider>
    </QueryClientProvider>
  )

describe('the agents list before the server has answered', () => {
  it('has its heading and columns, and lets the agent be added while its rows are read', async () => {
    show(
      <HostsPageClient
        source={{ pending: never() }}
        commands={{ pending: never() }}
        featureEnabled
        dockerEnabled
      />
    )
    expect(screen.getByRole('columnheader', { name: /^QEMU/ })).toBeInTheDocument()
    expect(screen.queryByText('No agents')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add agent' }))
    expect(within(await screen.findByRole('dialog')).getByRole('textbox', { name: /^Name/ })).toBeEnabled()
  })

  it('shows the agents this tab read last, whose actions wait', () => {
    client.setQueryData(virtualMachineHostsQueryKey, [localHost, lab])
    show(<HostsPageLoading />)
    expect(screen.getByRole('link', { name: 'Lab 1' })).toBeInTheDocument()
    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).toHaveAttribute('aria-disabled', 'true')
  })

  it('says that the agents could not be read, and forgets what it showed', async () => {
    client.setQueryData(virtualMachineHostsQueryKey, [lab])
    show(
      <HostsPageClient
        source={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'req-1' } } }}
        commands={{ value: agentCommands }}
        featureEnabled
        dockerEnabled
      />
    )
    expect(screen.getByText(/req-1/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lab 1' })).toBeNull()
    await waitFor(() => expect(client.getQueryData(virtualMachineHostsQueryKey)).toBeUndefined())
  })
})

describe('the page of an agent before the server has answered', () => {
  it('shows the agent that was chosen in the list', () => {
    path = '/admin/hosts/lab-1'
    client.setQueryData(virtualMachineHostsQueryKey, [localHost, lab])
    show(<HostPageLoading />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Lab 1')
    expect(screen.queryByRole('button', { name: 'Lab 1' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Overview' })).toHaveTextContent('9.0.0')
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/admin/hosts/lab-1/settings')
  })

  it('starts no form that would lose what is typed', () => {
    path = '/admin/hosts/lab-1/settings'
    client.setQueryData(virtualMachineHostsQueryKey, [lab])
    show(<HostPageLoading />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Lab 1')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('has its sections and titles for an agent that no list has', () => {
    path = '/admin/hosts/lab-1'
    show(<HostPageLoading />)
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument()
  })

  it('does not wait for its networks and storage pools', () => {
    path = '/admin/hosts/lab-1'
    show(
      <HostPageClient
        hostId='lab-1'
        initialHosts={[lab]}
        inventory={{ pending: never() }}
        featureEnabled
        dockerEnabled
      />
    )
    expect(screen.getByRole('heading', { name: 'On this agent' })).toBeInTheDocument()
    expect(screen.queryByText('Not available')).toBeNull()
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument()
  })
})

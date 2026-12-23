import { machineUnavailable } from '@rebroid/core/automation/schedule-skips'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AutomationTracesPage } from './automation-traces-page'
import type { AutomationRun } from '@/shared/contracts/automation'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/automations/workflows/workflow-1/runs',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(() => new Promise(() => undefined)), sendBff: vi.fn() }))

const phone = '6d8b5e09-e4bf-4568-9aa9-0572237c04d3'
const run: AutomationRun = {
  id: 'run-1',
  automationId: 'workflow-1',
  automationTriggerId: null,
  ownerUserId: 'owner',
  targetKind: 'external',
  targetDeviceId: phone,
  targetProfileMode: 'temporary',
  targetProfileName: null,
  trigger: 'manual',
  status: 'success',
  startedAt: '2026-11-01T00:00:00Z',
  completedAt: '2026-11-01T00:01:00Z',
  stepResults: [],
  error: null,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z'
}

it('links the phone of a run to its own page, which stays open when its workflows are not', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutomationTracesPage
        catalogDisabled
        applications={[{ kind: 'external', id: phone, name: 'Pixel' }]}
        automation={null}
        runs={[]}
        initialRun={run}
        selectedRunId={run.id}
      />
    </QueryClientProvider>
  )
  expect(screen.getByRole('link', { name: 'Pixel' })).toHaveAttribute('href', `/machines/external/${phone}`)
})

it('names and links the virtual machine of a run by its host, without a profile', () => {
  const machine = { kind: 'virtual-machine' as const, id: phone, icon: null }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutomationTracesPage
        applications={[
          { kind: 'managed', id: phone, name: 'Not this device' },
          { ...machine, hostId: 'attic', name: 'Not this copy' },
          { ...machine, hostId: 'lab', name: 'Build server' }
        ]}
        automation={null}
        runs={[]}
        initialRun={{ ...run, targetKind: 'virtual-machine', targetHostId: 'lab', targetProfileMode: null }}
        selectedRunId={run.id}
      />
    </QueryClientProvider>
  )
  expect(screen.getByRole('link', { name: 'Build server' })).toHaveAttribute('href', `/machines/vm/lab/${phone}`)
  expect(screen.queryByText('Profile')).toBeNull()
})

it('names the machine of a webhook delivery by its host, and says why no run started', () => {
  const uuid = phone
  const machine = { kind: 'virtual-machine' as const, id: uuid, icon: null }
  const outcome = { workflowId: 'workflow-1', targetDeviceId: uuid }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutomationTracesPage
        applications={[
          { ...machine, hostId: 'attic', name: 'Spare server' },
          { ...machine, hostId: 'lab', name: 'Build server' },
          { kind: 'external', id: 'tablet', name: 'Shop tablet' }
        ]}
        automation={{ id: 'workflow-1', name: 'Nightly' }}
        runs={[]}
        deliveries={[
          {
            id: 'delivery',
            endpointId: 'endpoint',
            endpointName: 'Builds',
            createdAt: '2026-11-01T00:00:00Z',
            outcomes: [
              {
                ...outcome,
                listenerId: 'away',
                target: { kind: 'virtual-machine', hostId: 'lab', uuid },
                status: 'unavailable',
                reason: machineUnavailable.hostAway
              },
              { ...outcome, listenerId: 'busy', targetDeviceId: 'tablet', status: 'target_busy' }
            ]
          }
        ]}
      />
    </QueryClientProvider>
  )
  expect(screen.getByRole('link', { name: 'Build server', hidden: true })).toHaveAttribute(
    'href',
    `/machines/vm/lab/${uuid}`
  )
  expect(screen.queryByText('Spare server')).toBeNull()
  expect(screen.getByText('The host of the virtual machine was not connected.')).toBeInTheDocument()
  expect(screen.getByText('Request received, no run started · Machine busy')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Shop tablet', hidden: true })).toBeInTheDocument()
})

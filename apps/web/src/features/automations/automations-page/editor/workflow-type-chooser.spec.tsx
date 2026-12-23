import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { withIntl } from '@/test/intl-provider'
import { AutomationCreatePageSkeleton } from '../automation-page-skeletons'
import { WorkflowTypeChooser } from './workflow-type-chooser'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const query = vi.hoisted(() => ({ value: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/automations/workflows/new',
  useSearchParams: () => new URLSearchParams(query.value)
}))

it('links each type to the editor for it', () => {
  render(<WorkflowTypeChooser types={['android', 'docker', 'virtual-machine']} />, { wrapper: withIntl('en') })
  expect(
    screen.getAllByRole('link', { name: /^(Android|Docker|Virtual machine)$/ }).map(link => link.getAttribute('href'))
  ).toEqual([
    '/automations/workflows/new?type=android',
    '/automations/workflows/new?type=docker',
    '/automations/workflows/new?type=virtual-machine'
  ])
  expect(screen.getByText('Runs on Docker containers of this server. Only administrators can use it.')).toBeVisible()
  expect(screen.getByText('You pick the machine for each run and schedule.')).toBeVisible()
})

it('loads as the cards only while the type has to be asked', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  const asks = (types: WorkflowMachineType[], search = '') => {
    query.value = search
    const { unmount } = render(
      <QueryClientWrapper>
        <FeatureFlagsProvider manifest={null}>
          <AutomationCreatePageSkeleton types={types} />
        </FeatureFlagsProvider>
      </QueryClientWrapper>
    )
    const asked = screen.queryByRole('group', { name: 'What does this workflow run on?' }) !== null
    unmount()
    return asked
  }
  const both: WorkflowMachineType[] = ['android', 'virtual-machine']
  expect(asks(both)).toBe(true)
  expect(asks(both, 'type=docker')).toBe(true)
  expect(asks(both, 'type=virtual-machine')).toBe(false)
  expect(asks(['android'])).toBe(false)
  vi.unstubAllGlobals()
})

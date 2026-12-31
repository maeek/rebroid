import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { WorkflowTypeChooser } from './workflow-type-chooser'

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
  expect(screen.getByText('Runs on Docker containers on this server. Only administrators can use it.')).toBeVisible()
  expect(screen.getByText('You pick the machine for each run and schedule.')).toBeVisible()
})

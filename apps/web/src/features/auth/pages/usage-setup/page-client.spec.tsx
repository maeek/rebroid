import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { SetupDraftProvider, useSetupDraft } from '@/features/auth/first-setup/setup-draft'
import { refreshUsageSetupSupportAction } from '@/server/orchestrator/settings/actions'
import { actionOk } from '@/shared/actions/action-result'
import { UsageSetupPageClient } from './page-client'
import type { UsageSetup, UsageSetupOption } from '@/shared/contracts/feature-flags'

const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next-auth/react', () => ({ signOut: vi.fn() }))
vi.mock('@/server/orchestrator/settings/actions', () => ({ refreshUsageSetupSupportAction: vi.fn() }))

const option = (overrides: Partial<UsageSetupOption> & Pick<UsageSetupOption, 'id'>): UsageSetupOption => ({
  flags: [],
  support: { status: 'available', message: '' },
  selectable: true,
  selected: true,
  requires: [],
  ...overrides
})

const setup = (options: UsageSetupOption[]): UsageSetup => ({
  status: 'pending',
  revision: 3,
  completedAt: null,
  completedBy: null,
  options
})

const available = setup([
  option({ id: 'android', requires: ['docker'], flags: ['feature.android'] }),
  option({ id: 'docker', flags: ['feature.docker'] }),
  option({
    id: 'virtual-machines',
    flags: ['feature.virtual-machines'],
    selected: false,
    support: { status: 'available', message: 'No local libvirt host. Add remote hosts after setup.' }
  })
])

const tile = (name: RegExp) => screen.getByRole('checkbox', { name })

const Kept = () => <output>{useSetupDraft().draft.selection?.selected.join()}</output>
const page = (options: UsageSetup) => (
  <SetupDraftProvider>
    <UsageSetupPageClient
      setup={options}
      displayName='Admin'
    />
    <Kept />
  </SetupDraftProvider>
)

beforeEach(() => router.push.mockReset())

it('pre-selects what is on now and keeps the choice for the next step', () => {
  render(page(available))

  expect(screen.getByRole('navigation', { name: 'Setup steps' })).toHaveTextContent('Step 3 of 4: Features')
  expect(tile(/^Android/)).toBeChecked()
  expect(tile(/^Docker/)).toBeChecked()
  expect(tile(/^Virtual machines/)).not.toBeChecked()
  expect(screen.getByText('No local libvirt host. Add remote hosts after setup.')).toBeVisible()

  fireEvent.click(tile(/^Virtual machines/))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByRole('status')).toHaveTextContent('android,docker,virtual-machines')
  expect(router.push).toHaveBeenCalledExactlyOnceWith('/setup/settings')
  expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/setup/backup')
})

it('puts what the others need last', () => {
  render(page(available))
  expect(screen.getAllByText(/^(Android|Docker|Virtual machines)$/).map(title => title.textContent)).toEqual([
    'Android',
    'Virtual machines',
    'Docker'
  ])
})

it('marks what may not work here although it can be chosen', () => {
  render(
    page(
      setup([
        option({
          id: 'android',
          flags: ['feature.android'],
          support: { status: 'available', message: 'The kernel has no binder.', warning: true }
        })
      ])
    )
  )
  expect(screen.getByText('The kernel has no binder.')).toHaveClass('text-warning')
  expect(tile(/^Android/)).toBeChecked()
})

it('links each choice to its guide and to the Compose lines it needs without choosing it', async () => {
  render(page(available))
  expect(screen.getByRole('link', { name: 'Documentation for Android, on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/maeek/rebroid/blob/main/docs/deployment.md#redroid-host-checks'
  )

  fireEvent.click(screen.getByRole('button', { name: 'Compose file for Virtual machines' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Set up Virtual machines' }))
  expect(dialog.getByRole('group', { name: 'compose.override.yaml' })).toHaveTextContent('LIBVIRT_LOCAL_HOST_ENABLED')
  expect(screen.getByRole('checkbox', { name: /^Virtual machines/, hidden: true })).not.toBeChecked()
})

it('clears Android with Docker, says why, and keeps Continue off with nothing selected', () => {
  render(page(available))

  fireEvent.click(tile(/^Docker/))

  expect(tile(/^Android/)).not.toBeChecked()
  expect(tile(/^Android/)).toHaveAccessibleDescription(expect.stringContaining('Cleared because it needs Docker.'))
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()

  fireEvent.click(tile(/^Android/))
  expect(tile(/^Docker/)).toBeChecked()
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
})

it('disables a tile whose backend is missing and checks again on request', async () => {
  const noDocker = setup([
    option({
      id: 'android',
      flags: ['feature.android'],
      requires: ['docker'],
      selectable: false,
      selected: true,
      support: { status: 'missing', message: 'Needs Docker. Docker socket not found at /var/run/docker.sock.' }
    }),
    option({
      id: 'docker',
      flags: ['feature.docker'],
      selectable: false,
      selected: true,
      support: { status: 'missing', message: 'Docker socket not found at /var/run/docker.sock.' }
    }),
    option({ id: 'virtual-machines', flags: ['feature.virtual-machines'], selected: false })
  ])
  vi.mocked(refreshUsageSetupSupportAction).mockResolvedValue(actionOk(available))
  render(page(noDocker))

  expect(tile(/^Docker/)).toHaveAttribute('aria-disabled', 'true')
  expect(tile(/^Docker/)).not.toBeChecked()
  expect(screen.getByText('Unavailable. Docker socket not found at /var/run/docker.sock.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()

  // Android also needs what Docker lacks here.
  fireEvent.click(screen.getByRole('button', { name: 'Set up Android' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Set up Android' }))
  const file = dialog.getByRole('group', { name: 'compose.override.yaml' })
  expect(file).toHaveTextContent('/var/run/docker.sock:/var/run/docker.sock')
  expect(file).toHaveTextContent('container_name: rebroid-display-sidecar')
  fireEvent.click(dialog.getAllByRole('button', { name: 'Close' })[0])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))

  await waitFor(() => expect(tile(/^Docker/)).not.toHaveAttribute('aria-disabled', 'true'))
  expect(refreshUsageSetupSupportAction).toHaveBeenCalledOnce()
})

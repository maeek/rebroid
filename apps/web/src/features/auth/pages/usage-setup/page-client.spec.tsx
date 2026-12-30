import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { applyUsageSetupAction, refreshUsageSetupSupportAction } from '@/server/orchestrator/settings/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { UsageSetupPageClient } from './page-client'
import type { UsageSetup, UsageSetupOption } from '@/shared/contracts/feature-flags'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next-auth/react', () => ({ signOut: vi.fn() }))
vi.mock('@/server/orchestrator/settings/actions', () => ({
  applyUsageSetupAction: vi.fn(),
  refreshUsageSetupSupportAction: vi.fn()
}))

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

beforeEach(() => {
  router.replace.mockReset()
  router.refresh.mockReset()
})

it('pre-selects Android and Docker and continues to the console with that selection', async () => {
  vi.mocked(applyUsageSetupAction).mockResolvedValue(actionOk({ revision: 4, features: [] }))
  render(
    <UsageSetupPageClient
      setup={available}
      displayName='Admin'
    />
  )

  expect(tile(/^Android/)).toBeChecked()
  expect(tile(/^Docker/)).toBeChecked()
  expect(tile(/^Virtual machines/)).not.toBeChecked()
  expect(screen.getByText('No local libvirt host. Add remote hosts after setup.')).toBeVisible()

  fireEvent.click(tile(/^Virtual machines/))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

  await waitFor(() =>
    expect(applyUsageSetupAction).toHaveBeenCalledWith({
      revision: 3,
      selection: ['android', 'docker', 'virtual-machines']
    })
  )
  expect(router.replace).toHaveBeenCalledWith('/machines')
  expect(router.refresh).toHaveBeenCalledOnce()
})

it('links each choice to its guide and to the Compose lines it needs without choosing it', async () => {
  render(
    <UsageSetupPageClient
      setup={available}
      displayName='Admin'
    />
  )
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
  render(
    <UsageSetupPageClient
      setup={available}
      displayName='Admin'
    />
  )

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
  render(
    <UsageSetupPageClient
      setup={noDocker}
      displayName='Admin'
    />
  )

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

it('keeps the selection and says why when saving fails', async () => {
  vi.mocked(applyUsageSetupAction).mockResolvedValue(
    actionError({ code: 'validation', message: 'Select at least one option.' })
  )
  render(
    <>
      <UsageSetupPageClient
        setup={available}
        displayName='Admin'
      />
      <Toaster />
    </>
  )

  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

  expect(await screen.findByTestId('toast-danger')).toHaveTextContent('Could not continue')
  expect(tile(/^Android/)).toBeChecked()
  expect(router.replace).not.toHaveBeenCalled()
})

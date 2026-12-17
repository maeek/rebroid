import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { RunWorkflowOnDevice } from './run-workflow-on-device'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/lib/navigation/back-layers', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/navigation/back-layers')>()),
  afterClosingBackEntry: (fn: () => void) => fn()
}))
const workflow = { id: 'my-workflow', name: 'Check inventory' }

beforeEach(() => vi.resetAllMocks())

it.each([
  ['managed', '/machines/android/phone?view=workflows&launchWorkflow=my-workflow'],
  ['external', '/machines/external/phone?view=workflows&launchWorkflow=my-workflow']
])('opens the %s run form only after the operator chooses a target', async (kind, href) => {
  vi.mocked(getBff).mockResolvedValue({ workflows: [workflow], targets: [{ id: 'phone', name: 'Shop phone', kind }] })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RunWorkflowOnDevice workflow={workflow} />
    </QueryClientProvider>
  )
  expect(getBff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Run on device…' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Run on device' }))
  expect(dialog.getByRole('button', { name: 'Review run' })).toBeDisabled()
  fireEvent.click(await dialog.findByRole('combobox', { name: /Target device/ }))
  fireEvent.click(await screen.findByRole('option', { name: /^Shop phone/ }))
  expect(push).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Review run' }))
  expect(push).toHaveBeenCalledExactlyOnceWith(href)
})

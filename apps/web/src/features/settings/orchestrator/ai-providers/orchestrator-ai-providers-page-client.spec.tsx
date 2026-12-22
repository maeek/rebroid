import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  deleteAutomationAiProvidersAction,
  setAutomationAiProvidersEnabledAction
} from '@/server/orchestrator/settings/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { OrchestratorAiProvidersPageClient } from './orchestrator-ai-providers-page-client'
import { createProviderDraft } from './provider-form-model'

const refresh = vi.fn()

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/admin/integrations/ai-providers',
  useRouter: () => ({ push: vi.fn(), refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/settings/actions', () => ({
  checkAutomationAiProviderCandidateHealthAction: vi.fn(),
  checkAutomationAiProviderHealthAction: vi.fn(() => new Promise(() => undefined)),
  createAutomationAiProviderAction: vi.fn(),
  deleteAutomationAiProvidersAction: vi.fn(),
  setAutomationAiProvidersEnabledAction: vi.fn()
}))

const providers = ['Alpha', 'Bravo'].map(label => ({
  ...createProviderDraft('ollama'),
  id: label.toLowerCase(),
  label,
  enabled: true
}))
const checkbox = (name: string) =>
  within(screen.getByRole('row', { name: new RegExp(name) })).getByRole('checkbox', { name: 'Select row' })

const renderSelected = () => {
  render(
    <OrchestratorAiProvidersPageClient
      initialProviders={providers}
      initialSettings={{ aiContextualSuggestionsEnabled: true } as never}
    />,
    { wrapper: QueryClientWrapper }
  )
  for (const { label } of providers) fireEvent.click(checkbox(label))
}

beforeEach(() => vi.clearAllMocks())

it('disables the selected providers in one request and keeps the one that failed selected', async () => {
  vi.mocked(setAutomationAiProvidersEnabledAction).mockResolvedValue(
    actionOk([actionOk({ ...providers[0], enabled: false }), actionError({ message: 'In use.', code: 'conflict' })])
  )
  renderSelected()
  fireEvent.click(screen.getByRole('button', { name: 'Disable selected' }))

  await waitFor(() => expect(checkbox('Alpha')).not.toBeChecked())
  expect(checkbox('Bravo')).toBeChecked()
  expect(setAutomationAiProvidersEnabledAction).toHaveBeenCalledExactlyOnceWith(['alpha', 'bravo'], false)
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ variant: 'danger' }))
  // The change that worked refreshes the page itself.
  expect(refresh).not.toHaveBeenCalled()
})

it('rereads the page after a lost request, which may have changed providers', async () => {
  vi.mocked(setAutomationAiProvidersEnabledAction).mockRejectedValue(new Error('Offline'))
  renderSelected()
  fireEvent.click(screen.getByRole('button', { name: 'Disable selected' }))

  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(checkbox('Alpha')).toBeChecked()
})

it('deletes the selected providers in one request and leaves the refresh to the server', async () => {
  vi.mocked(deleteAutomationAiProvidersAction).mockResolvedValue(actionOk([actionOk(undefined), actionOk(undefined)]))
  renderSelected()
  fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Delete/ }))

  await waitFor(() => expect(screen.queryByText('Alpha')).toBeNull())
  expect(screen.queryByText('Bravo')).toBeNull()
  expect(deleteAutomationAiProvidersAction).toHaveBeenCalledExactlyOnceWith(['alpha', 'bravo'])
  expect(refresh).not.toHaveBeenCalled()
})

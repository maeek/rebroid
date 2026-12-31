import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import {
  deleteWorkspaceTemplateAction,
  deleteWorkspaceTemplatesAction,
  offerWorkspaceTemplateAction,
  offerWorkspaceTemplatesAction
} from '@/server/orchestrator/container-workspaces/template-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { workspaceTemplatesQueryKey } from '@/shared/model/machines/container-workspace'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { managedTemplate, previewGroups, previewTemplates } from './preview-data'
import { TemplatesPage } from './templates-page'
import type { WorkspaceTemplate, WorkspaceTemplates } from '@/shared/contracts/container-workspaces'
import type { PageRead } from '@/shared/model/streamed'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/workspaces/templates',
  useRouter: () => router
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/container-workspaces/template-actions', () => ({
  deleteWorkspaceTemplateAction: vi.fn(),
  deleteWorkspaceTemplatesAction: vi.fn(),
  offerWorkspaceTemplateAction: vi.fn(),
  offerWorkspaceTemplatesAction: vi.fn()
}))

const show = (templates: WorkspaceTemplate[] = previewTemplates) => {
  vi.mocked(getBff).mockResolvedValue({ templates })
  return render(
    <TooltipProvider>
      <TemplatesPage
        source={{ value: { ok: true, data: { templates } } }}
        groups={previewGroups}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
}
const row = (name: string) =>
  screen.getAllByRole('row').find(candidate => within(candidate).queryByRole('link', { name }))!

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(offerWorkspaceTemplateAction).mockResolvedValue(actionOk(managedTemplate))
  vi.mocked(deleteWorkspaceTemplateAction).mockResolvedValue(actionOk(undefined))
})

describe('who may use a workspace', () => {
  it('names the groups, or says that it is everyone or nobody', () => {
    show()
    expect(within(row('Chromium')).getByText('Everyone')).toBeInTheDocument()
    expect(within(row('Private browser')).getByText('Office, School')).toBeInTheDocument()
    expect(within(row(previewTemplates[2].name)).getByText('Administrators only')).toBeInTheDocument()
  })
})

it('finds an own image by its reference', async () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  const filters = within(screen.getByRole('dialog'))
  fireEvent.change(filters.getByRole('searchbox'), { target: { value: 'registry.example.com' } })
  fireEvent.click(filters.getByRole('button', { name: 'Done' }))
  expect(await screen.findByRole('link', { name: previewTemplates[2].name })).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Chromium' })).toBeNull())
})

describe('the switch in a row', () => {
  it('changes only that, and reads the list again', async () => {
    show([managedTemplate])
    vi.mocked(getBff).mockResolvedValue({ templates: [{ ...managedTemplate, enabled: false }] })
    fireEvent.click(screen.getByRole('switch', { name: 'Make Chromium unavailable' }))
    expect(await screen.findByRole('switch', { name: 'Make Chromium available' })).toBeInTheDocument()
    expect(offerWorkspaceTemplateAction).toHaveBeenCalledExactlyOnceWith({ id: managedTemplate.id, enabled: false })
    expect(router.push).not.toHaveBeenCalled()
  })

  it('does not replace settings that cannot be read', () => {
    show()
    const unreadable = row(previewTemplates[2].name)
    expect(within(unreadable).getByRole('switch')).toHaveAttribute('data-disabled')
    expect(within(unreadable).getByText('The saved settings cannot be read')).toBeInTheDocument()
  })
})

describe('deleting', () => {
  const openMenu = async (name: string) => {
    fireEvent.contextMenu(row(name))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    return screen.findByRole('dialog', { name: `Delete ${name}?` })
  }

  it('says what happens to the containers that were made from it', async () => {
    show()
    const dialog = await openMenu('Chromium')
    expect(dialog).toHaveTextContent(
      '2 containers created from it are not deleted, but they cannot be started again after they stop.'
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleteWorkspaceTemplateAction).toHaveBeenCalledWith(managedTemplate.id))
  })

  it('keeps the dialog open with the reason when it is refused', async () => {
    vi.mocked(deleteWorkspaceTemplateAction).mockResolvedValue(actionError({ code: 'conflict', message: 'Refused.' }))
    show()
    const dialog = await openMenu('Private browser')
    expect(dialog).not.toHaveTextContent('created from it')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByText(/Refused\./)).toBeInTheDocument()
  })
})

describe('with several selected', () => {
  const [chromium, privateBrowser, unreadable] = previewTemplates
  const select = (...names: string[]) => {
    for (const name of names) fireEvent.click(within(row(name)).getByRole('checkbox'))
  }

  it('changes what is offered, but not where the settings cannot be read', async () => {
    vi.mocked(offerWorkspaceTemplatesAction).mockResolvedValue(actionOk([actionOk(chromium), actionOk(privateBrowser)]))
    show()
    select(chromium.name, privateBrowser.name, unreadable.name)
    fireEvent.click(screen.getByRole('button', { name: 'Make unavailable (2)' }))
    await waitFor(() =>
      expect(offerWorkspaceTemplatesAction).toHaveBeenCalledExactlyOnceWith([chromium.id, privateBrowser.id], false)
    )
    // The one that was left out stays selected.
    await waitFor(() => expect(within(row(chromium.name)).getByRole('checkbox')).not.toBeChecked())
    expect(within(row(unreadable.name)).getByRole('checkbox')).toBeChecked()
  })

  it('deletes them after one question, from the menu of any of them', async () => {
    vi.mocked(deleteWorkspaceTemplatesAction).mockResolvedValue(actionOk([actionOk(undefined), actionOk(undefined)]))
    show()
    select(chromium.name, privateBrowser.name)
    fireEvent.contextMenu(row(privateBrowser.name))
    const remove = await screen.findByRole('menuitem', { name: 'Delete selected (2)' })
    expect(remove).toHaveAttribute('data-variant', 'danger')
    fireEvent.click(remove)
    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 selected workspaces?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(deleteWorkspaceTemplatesAction).toHaveBeenCalledExactlyOnceWith([chromium.id, privateBrowser.id])
    )
    expect(deleteWorkspaceTemplateAction).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

it('leads to a new workspace from an empty list', () => {
  show([])
  expect(screen.getByRole('link', { name: 'New workspace' })).toHaveAttribute('href', '/admin/workspaces/templates/new')
})

it('shows the workspaces seen last, and changes nothing by them', async () => {
  const client = new QueryClient()
  client.setQueryData(workspaceTemplatesQueryKey, { templates: [managedTemplate] })
  const late = Promise.withResolvers<PageRead<WorkspaceTemplates>>()
  vi.mocked(getBff).mockResolvedValue({ templates: [managedTemplate] })
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <TemplatesPage
          source={{ pending: late.promise }}
          groups={previewGroups}
        />
      </TooltipProvider>
    </QueryClientProvider>
  )
  expect(screen.getByRole('link', { name: 'Chromium' })).toBeInTheDocument()
  expect(screen.getByRole('switch')).toHaveAttribute('data-disabled')
  fireEvent.click(screen.getByRole('button', { name: 'New workspace' }))
  expect(router.push).toHaveBeenCalledWith('/admin/workspaces/templates/new')

  await act(async () => late.resolve({ ok: true, data: { templates: [managedTemplate] } }))
  expect(screen.getByRole('switch')).not.toHaveAttribute('data-disabled')
})

it('says so when the workspaces cannot be read', () => {
  render(
    <TemplatesPage
      source={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'r-8' } } }}
      groups={previewGroups}
    />,
    { wrapper: QueryClientWrapper }
  )
  expect(screen.getByText('Could not load the workspaces')).toBeInTheDocument()
  expect(screen.queryByRole('grid')).toBeNull()
})

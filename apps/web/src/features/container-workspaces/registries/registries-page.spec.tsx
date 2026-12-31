import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  deleteWorkspaceRegistriesAction,
  deleteWorkspaceRegistryAction,
  refreshWorkspaceRegistriesAction,
  saveWorkspaceRegistryAction
} from '@/server/orchestrator/container-workspaces/registry-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { previewRegistries } from '../preview-data'
import { RegistriesPage } from './registries-page'
import type { WorkspaceRegistries } from '@/shared/contracts/container-workspaces'
import type { PageRead } from '@/shared/model/streamed'

vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/workspaces/registries'
}))
vi.mock('@/server/orchestrator/container-workspaces/registry-actions', () => ({
  deleteWorkspaceRegistriesAction: vi.fn(),
  deleteWorkspaceRegistryAction: vi.fn(),
  refreshWorkspaceRegistriesAction: vi.fn(),
  saveWorkspaceRegistryAction: vi.fn()
}))

const [example] = previewRegistries.registries
const added = {
  ...example,
  id: 'new',
  name: 'Own images',
  url: 'https://own.example.com/a.json',
  images: 3,
  templates: 0
}
const row = (name: string) => screen.getAllByRole('row').find(candidate => within(candidate).queryByText(name))!
const choose = async (action: string) => {
  fireEvent.contextMenu(row(example.name))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

const show = (registries = previewRegistries) =>
  render(
    <TooltipProvider>
      <RegistriesPage source={{ value: { ok: true, data: registries } }} />
    </TooltipProvider>
  )

beforeEach(() => vi.resetAllMocks())

it('lists the images of the release first, without actions', () => {
  show()
  const builtIn = within(row('Built-in images'))
  expect(builtIn.getByText('linuxserver.io')).toBeInTheDocument()
  expect(builtIn.getByText('36')).toBeInTheDocument()
  expect(builtIn.queryByRole('button', { name: /^Update/ })).toBeNull()
  expect(builtIn.queryByRole('button', { name: 'Open row actions' })).toBeNull()
  // Selecting all leaves it out, so the count is that of the added ones.
  fireEvent.click(screen.getAllByRole('checkbox')[0])
  expect(screen.getByRole('button', { name: 'Remove selected (1)' })).toBeEnabled()
  expect(within(row(example.name)).getByText(example.url)).toBeInTheDocument()
})

describe('adding a registry', () => {
  const add = async (url: string) => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Add registry' }))
    fireEvent.change(await screen.findByRole('textbox', { name: /Link/ }), { target: { value: url } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  }

  it('sends the link and shows what was found', async () => {
    vi.mocked(saveWorkspaceRegistryAction).mockResolvedValue(actionOk(added))
    await add(` ${added.url} `)
    await waitFor(() => expect(row(added.name)).toBeDefined())
    expect(saveWorkspaceRegistryAction).toHaveBeenCalledExactlyOnceWith({ id: null, url: added.url })
  })

  it('sends no link without HTTPS', async () => {
    await add('http://own.example.com/a.json')
    expect(await screen.findByText(/Enter a link that starts with https/)).toBeInTheDocument()
    expect(saveWorkspaceRegistryAction).not.toHaveBeenCalled()
  })

  it('says what is wrong with the file', async () => {
    vi.mocked(saveWorkspaceRegistryAction).mockResolvedValue(
      actionError({
        message: 'images.0.name: Required',
        messageKey: 'errors.orchestrator.workspace_registry_invalid',
        code: 'validation',
        fieldErrors: { file: ['images.0.name: Required'] }
      })
    )
    await add(added.url)
    expect(await screen.findByText(/The file is not a valid image registry/)).toBeInTheDocument()
    expect(screen.getByText('images.0.name: Required')).toBeInTheDocument()
  })
})

it('reads a registry again from its link', async () => {
  show()
  vi.mocked(saveWorkspaceRegistryAction).mockResolvedValue(actionOk({ ...example, images: 14 }))
  await choose('Update')
  expect(await screen.findByText('14')).toBeInTheDocument()
  expect(saveWorkspaceRegistryAction).toHaveBeenCalledExactlyOnceWith({ id: example.id, url: example.url })
})

it('says how many workspaces a removal affects', async () => {
  show()
  vi.mocked(deleteWorkspaceRegistryAction).mockResolvedValue(actionOk(undefined))
  await choose('Remove')
  const dialog = within(await screen.findByRole('dialog', { name: `Remove ${example.name}?` }))
  expect(dialog.getByText(/2 workspaces use images from it/)).toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'Remove' }))
  await waitFor(() => expect(row(example.name)).toBeUndefined())
  expect(deleteWorkspaceRegistryAction).toHaveBeenCalledExactlyOnceWith(example.id)
})

describe('with several selected', () => {
  const both = { ...previewRegistries, registries: [example, added] }
  const showSelected = () => {
    show(both)
    for (const { name } of both.registries) fireEvent.click(within(row(name)).getByRole('checkbox'))
  }

  it('reads them again and says which one failed', async () => {
    vi.mocked(refreshWorkspaceRegistriesAction).mockResolvedValue(
      actionOk([actionOk({ ...example, images: 14 }), actionError({ code: 'validation', message: 'Not found.' })])
    )
    showSelected()
    fireEvent.click(screen.getByRole('button', { name: 'Update selected (2)' }))
    expect(await screen.findByText('14')).toBeInTheDocument()
    expect(refreshWorkspaceRegistriesAction).toHaveBeenCalledExactlyOnceWith(
      both.registries.map(({ id, url }) => ({ id, url }))
    )
    // What failed stays selected, for another try.
    await waitFor(() => expect(within(row(example.name)).getByRole('checkbox')).not.toBeChecked())
    expect(within(row(added.name)).getByRole('checkbox')).toBeChecked()
  })

  it('removes them after one question', async () => {
    vi.mocked(deleteWorkspaceRegistriesAction).mockResolvedValue(actionOk([actionOk(undefined), actionOk(undefined)]))
    showSelected()
    fireEvent.contextMenu(row(added.name))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove selected (2)' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove 2 selected registries?' }))
    expect(dialog.getByText(/2 workspaces use images from them/)).toBeInTheDocument()
    fireEvent.click(dialog.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(row(example.name)).toBeUndefined())
    expect(row(added.name)).toBeUndefined()
    expect(deleteWorkspaceRegistriesAction).toHaveBeenCalledExactlyOnceWith([example.id, added.id])
  })
})

it('keeps a registry that was added before the list was read', async () => {
  vi.mocked(saveWorkspaceRegistryAction).mockResolvedValue(actionOk(added))
  const late = Promise.withResolvers<PageRead<WorkspaceRegistries>>()
  render(
    <TooltipProvider>
      <RegistriesPage source={{ pending: late.promise }} />
    </TooltipProvider>
  )
  fireEvent.click(screen.getByRole('button', { name: 'Add registry' }))
  fireEvent.change(await screen.findByRole('textbox', { name: /Link/ }), { target: { value: added.url } })
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  await act(async () => late.resolve({ ok: true, data: previewRegistries }))
  expect(row(added.name)).toBeInTheDocument()
  expect(row(example.name)).toBeInTheDocument()
})

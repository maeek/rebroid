import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  deleteContainerWorkspacesAction,
  startContainerWorkspaceAction,
  stopContainerWorkspaceAction
} from '@/server/orchestrator/container-workspaces/actions'
import { actionOk } from '@/shared/actions/action-result'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { previewWorkspace } from '../preview-data'
import { previewContainerWorkspaceInventory } from './container-workspace-inventory-preview-data'
import { useContainerWorkspaceInventory } from './use-container-workspace-inventory'
import type { ContainerWorkspaceInventory } from './container-workspace-inventory'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toastFailure: vi.fn(),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({
  startContainerWorkspaceAction: vi.fn(),
  startContainerWorkspacesAction: vi.fn(),
  stopContainerWorkspaceAction: vi.fn(),
  stopContainerWorkspacesAction: vi.fn(),
  deleteContainerWorkspaceAction: vi.fn(),
  deleteContainerWorkspacesAction: vi.fn(),
  resetContainerWorkspaceHomeAction: vi.fn(),
  setContainerWorkspaceColorAction: vi.fn(),
  setContainerWorkspaceIdleLimitAction: vi.fn()
}))

type Shown = { query?: string; inventory?: ContainerWorkspaceInventory; selected?: string[]; list?: boolean }

const toggle = vi.fn()
const startSelecting = vi.fn()

/** The containers the way the Machines page draws them. */
const Machines = ({ query = '', inventory = previewContainerWorkspaceInventory(), selected, list }: Shown) => {
  const kind = useContainerWorkspaceInventory({
    inventory,
    filters: readFilters(new URLSearchParams(query)),
    userId: 'preview-owner',
    showOwner: true,
    selection: { active: !!selected, ids: new Set(selected), toggle, start: startSelecting, end: vi.fn() }
  })
  return (
    <>
      <p>{`${kind.shown ? 'shown' : 'hidden'}, ${kind.failed ? 'failed' : 'read'}`}</p>
      {kind.notices}
      {kind.dialogs}
      {Object.entries(kind.selection?.actions ?? {}).map(([id, action]) => (
        <button
          key={id}
          type='button'
          title={action.consequence}
          onClick={() => void action.run()}
        >
          {`${id}: ${action.targets.map(({ name }) => name).join(', ')}`}
        </button>
      ))}
      {list ? (
        <ul>{kind.rows.map(kind.row)}</ul>
      ) : (
        <DeviceGallery
          label='Machines'
          items={kind.rows.map(item => ({
            key: item.id,
            ratio: kind.ratio(item, undefined),
            node: kind.tile(item, undefined)
          }))}
        />
      )}
    </>
  )
}
const show = (props: Shown = {}) =>
  render(
    <TooltipProvider>
      <Machines {...props} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
})

it('describes each container by its state, what it was made from and owner and links its page', () => {
  show()
  const tile = screen.getByRole('link', { name: 'Open Research browser' })
  expect(tile).toHaveAttribute('href', `/machines/containers/${previewWorkspace.id}`)
  expect(tile).toHaveAccessibleDescription('Running')
  expect(screen.getByText('Container · Accounting · Alex Kim')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open Office desktop' })).toHaveAccessibleDescription('Stopped Ephemeral')
})

it('filters by search, state and owner', () => {
  show({ query: 'q=xfce&status=stopped' })
  expect(screen.getAllByRole('link').map(link => link.getAttribute('aria-label'))).toEqual(['Open Office desktop'])
})

it('asks nothing and shows nothing while it is hidden', () => {
  show({ inventory: { status: 'hidden' } })
  expect(screen.getByText('hidden, read')).toBeInTheDocument()
  expect(screen.queryByRole('link')).toBeNull()
  expect(getBff).not.toHaveBeenCalled()
})

it('reports a failed read until the browser has the list itself', async () => {
  const { abilities, list } = previewContainerWorkspaceInventory()
  vi.mocked(getBff).mockResolvedValue(list)
  show({ inventory: { status: 'unavailable', abilities } })
  expect(screen.getByText('shown, failed')).toBeInTheDocument()

  expect(await screen.findByRole('link', { name: 'Open Research browser' })).toBeInTheDocument()
  expect(screen.getByText('shown, read')).toBeInTheDocument()
})

it('says that states may be old while the container engine is silent', () => {
  const inventory = previewContainerWorkspaceInventory()
  show({
    inventory: {
      ...inventory,
      list: {
        workspaces: [{ ...previewWorkspace, state: 'unknown' }],
        unavailable: 'container_engine_unavailable'
      } as typeof inventory.list
    }
  })
  expect(screen.getByText('The container engine is not responding')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open Research browser' })).toHaveAccessibleDescription('Unknown')
  expect(screen.queryByRole('button', { name: /^(Start|Stop) — / })).toBeNull()
})

it('starts and stops from the list and shows the state the answer names', async () => {
  vi.mocked(stopContainerWorkspaceAction).mockResolvedValue(actionOk({ ...previewWorkspace, state: 'stopping' }))
  show({ list: true })
  expect(screen.getByRole('button', { name: 'Start — Office desktop' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Stop — Research browser' }))

  expect(await screen.findByText('Stopping')).toBeInTheDocument()
  expect(stopContainerWorkspaceAction).toHaveBeenCalledWith(previewWorkspace.id)
  expect(startContainerWorkspaceAction).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})

it('offers no switch to an account that may only look', async () => {
  show({
    list: true,
    inventory: {
      ...previewContainerWorkspaceInventory(),
      abilities: containerWorkspaceAbilities({ 'container-workspaces:view': true }, false)
    }
  })
  await waitFor(() => expect(getBff).toHaveBeenCalled())
  expect(screen.queryByRole('button', { name: /^(Start|Stop|start:|stop:|delete:)/ })).toBeNull()
})

it('is chosen as a tile and as a row, and starts a selection from its menu', async () => {
  const view = show({ selected: [previewWorkspace.id] })
  const chosen = screen.getByRole('button', { name: /^Select Research browser/ })
  expect(chosen).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('button', { name: /^(Start|Stop) — / })).toBeNull()
  fireEvent.click(chosen)
  expect(toggle).toHaveBeenCalledExactlyOnceWith(previewWorkspace.id)
  view.unmount()

  const list = show({ selected: [], list: true })
  expect(screen.getByRole('checkbox', { name: /^Select Office desktop/ })).not.toBeChecked()
  list.unmount()

  show()
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Open Research browser' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Select' }))
  expect(startSelecting).toHaveBeenCalledExactlyOnceWith([previewWorkspace.id])
})

it('acts on the chosen ones only, and says which files a stop and a delete take', async () => {
  vi.mocked(deleteContainerWorkspacesAction).mockResolvedValue(actionOk([actionOk(previewWorkspace)]))
  const inventory = previewContainerWorkspaceInventory()
  const temporary = { ...previewWorkspace, id: 'temporary', name: 'Scratch', keepsHome: false }
  show({
    selected: [previewWorkspace.id, temporary.id],
    inventory: { ...inventory, list: { workspaces: [...inventory.list.workspaces, temporary] } }
  })
  expect(screen.getByRole('button', { name: 'start:' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'stop: Research browser, Scratch' })).toHaveAttribute(
    'title',
    'The files in 1 container that keeps none are deleted and cannot be recovered.'
  )
  fireEvent.click(screen.getByRole('button', { name: 'delete: Research browser, Scratch' }))
  await waitFor(() =>
    expect(deleteContainerWorkspacesAction).toHaveBeenCalledExactlyOnceWith([
      { id: previewWorkspace.id, removal: { deleteHome: false } },
      { id: 'temporary', removal: { deleteHome: true } }
    ])
  )
})

it('offers everything its page does in the context menu, with Delete last', async () => {
  show()
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Open Office desktop' }))
  const menu = await screen.findByRole('menu', { name: 'Actions for Office desktop' })
  const items = within(menu).getAllByRole('menuitem')
  expect(items[0]).toHaveTextContent('Open')
  expect(items.map(item => item.textContent)).toContain('Start')
  expect(items.at(-1)).toHaveTextContent(/^Delete$/)
  fireEvent.click(items.at(-1)!)
  expect(await screen.findByRole('dialog', { name: 'Delete Office desktop?' })).toBeVisible()
})

it('takes no part in a selection for an account that may only look', () => {
  show({
    selected: [],
    inventory: {
      ...previewContainerWorkspaceInventory(),
      abilities: containerWorkspaceAbilities({ 'container-workspaces:view': true }, false)
    }
  })
  for (const tile of screen.getAllByRole('listitem', { hidden: true })) expect(tile).toHaveAttribute('inert')
})

it('finds a container by the workspace and by the image', () => {
  const view = show({ query: 'q=accounting' })
  expect(screen.getAllByRole('link')).toHaveLength(1)
  view.unmount()
  show({ query: 'q=xfce' })
  expect(screen.getAllByRole('link')).toHaveLength(1)
})

it('does not repeat the name of what a container was made from', () => {
  const inventory = previewContainerWorkspaceInventory()
  show({
    inventory: { ...inventory, list: { workspaces: [{ ...previewWorkspace, name: 'Chromium' }] } }
  })
  expect(screen.getAllByText('Chromium')).toHaveLength(1)
  expect(screen.getByText('Container')).toBeInTheDocument()
})

it('asks before it stops a container that keeps no files', async () => {
  const temporary = { ...previewWorkspace, keepsHome: false }
  vi.mocked(stopContainerWorkspaceAction).mockResolvedValue(actionOk({ ...temporary, state: 'stopping' }))
  const inventory = previewContainerWorkspaceInventory()
  show({ list: true, inventory: { ...inventory, list: { workspaces: [temporary] } } })
  fireEvent.click(screen.getByRole('button', { name: 'Stop — Research browser' }))
  const dialog = await screen.findByRole('dialog', { name: 'Stop Research browser?' })
  expect(stopContainerWorkspaceAction).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stop and delete files' }))
  await waitFor(() => expect(stopContainerWorkspaceAction).toHaveBeenCalledExactlyOnceWith(previewWorkspace.id))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('offers no start for a container whose template was deleted', () => {
  const inventory = previewContainerWorkspaceInventory()
  show({
    list: true,
    inventory: { ...inventory, list: { workspaces: [{ ...previewWorkspace, state: 'stopped', template: null }] } }
  })
  expect(screen.queryByRole('button', { name: /^Start — / })).toBeNull()
})

it('covers the icon of a running container with its screen, for an account that may open it', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.report([{ isIntersecting: true }])
      }
      disconnect() {}
    }
  )
  vi.mocked(getBff).mockImplementation(path =>
    path.endsWith('/screenshot') ? Promise.resolve({ webpBase64: 'UklG' }) : new Promise(() => {})
  )
  const inventory = previewContainerWorkspaceInventory()
  const { unmount } = show({ inventory })
  expect(await screen.findByRole('img', { name: 'Screen of Research browser' })).toHaveAttribute(
    'src',
    'data:image/webp;base64,UklG'
  )
  expect(screen.queryByRole('img', { name: 'Screen of Office desktop' })).toBeNull()
  unmount()

  vi.mocked(getBff).mockClear()
  show({
    inventory: { ...inventory, abilities: containerWorkspaceAbilities({ 'container-workspaces:view': true }, false) }
  })
  expect(vi.mocked(getBff).mock.calls.filter(([path]) => path.endsWith('/screenshot'))).toEqual([])
})

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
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
  stopContainerWorkspaceAction: vi.fn()
}))

type Shown = { query?: string; inventory?: ContainerWorkspaceInventory; selecting?: boolean; list?: boolean }

/** The containers the way the Machines page draws them. */
const Machines = ({ query = '', inventory = previewContainerWorkspaceInventory(), selecting = false, list }: Shown) => {
  const kind = useContainerWorkspaceInventory({
    inventory,
    filters: readFilters(new URLSearchParams(query)),
    userId: 'preview-owner',
    showOwner: true,
    selecting
  })
  return (
    <>
      <p>{`${kind.shown ? 'shown' : 'hidden'}, ${kind.failed ? 'failed' : 'read'}`}</p>
      {kind.notices}
      {kind.dialogs}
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
  expect(screen.queryByRole('button')).toBeNull()
})

it('steps aside while other machines are selected', () => {
  show({ selecting: true })
  for (const tile of screen.getAllByRole('listitem', { hidden: true })) expect(tile).toHaveAttribute('inert')
  expect(screen.queryByRole('button', { name: /^(Start|Stop) — / })).toBeNull()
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
    path.endsWith('/screenshot') ? Promise.resolve({ pngBase64: 'iVBO' }) : new Promise(() => {})
  )
  const inventory = previewContainerWorkspaceInventory()
  const { unmount } = show({ inventory })
  expect(await screen.findByRole('img', { name: 'Screen of Research browser' })).toHaveAttribute(
    'src',
    'data:image/png;base64,iVBO'
  )
  expect(screen.queryByRole('img', { name: 'Screen of Office desktop' })).toBeNull()
  unmount()

  vi.mocked(getBff).mockClear()
  show({
    inventory: { ...inventory, abilities: containerWorkspaceAbilities({ 'container-workspaces:view': true }, false) }
  })
  expect(vi.mocked(getBff).mock.calls.filter(([path]) => path.endsWith('/screenshot'))).toEqual([])
})

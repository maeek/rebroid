import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import {
  deleteContainerWorkspacesAction,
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
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
})

it('filters by search, state and owner', () => {
  show({ query: 'q=xfce&status=stopped' })
  expect(screen.getAllByRole('link').map(link => link.getAttribute('aria-label'))).toEqual(['Open Office desktop'])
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
    '1 container does not keep files. Its files are deleted and cannot be recovered.'
  )
  fireEvent.click(screen.getByRole('button', { name: 'delete: Research browser, Scratch' }))
  await waitFor(() =>
    expect(deleteContainerWorkspacesAction).toHaveBeenCalledExactlyOnceWith([
      { id: previewWorkspace.id, removal: { deleteHome: false } },
      { id: 'temporary', removal: { deleteHome: true } }
    ])
  )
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

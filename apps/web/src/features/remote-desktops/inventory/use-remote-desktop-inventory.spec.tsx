import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { deleteRemoteDesktopsAction } from '@/server/orchestrator/remote-desktops/actions'
import { actionOk } from '@/shared/actions/action-result'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { previewRemoteDesktop } from '../preview-data'
import { previewRemoteDesktopInventory } from './remote-desktop-inventory-preview-data'
import { useRemoteDesktopInventory } from './use-remote-desktop-inventory'
import type { RemoteDesktopInventory } from './remote-desktop-inventory'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh })
}))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({
  updateRemoteDesktopAction: vi.fn(),
  deleteRemoteDesktopAction: vi.fn(),
  deleteRemoteDesktopsAction: vi.fn()
}))

type Shown = { query?: string; inventory?: RemoteDesktopInventory; selected?: string[]; list?: boolean }

const toggle = vi.fn()
beforeEach(() => vi.clearAllMocks())

/** The remote desktops the way the Machines page draws them. */
const Machines = ({ query = '', inventory = previewRemoteDesktopInventory(), selected, list }: Shown) => {
  const kind = useRemoteDesktopInventory({
    inventory,
    filters: readFilters(new URLSearchParams(query)),
    userId: 'preview-owner',
    showOwner: true,
    selection: { active: !!selected, ids: new Set(selected), toggle, start: vi.fn(), end: vi.fn() }
  })
  const removal = kind.selection?.actions.delete
  const running = kind.all.filter(item => kind.model.running(item)).length
  return (
    <>
      <p>{`${kind.shown ? 'shown' : 'hidden'}, ${kind.failed ? 'failed' : 'read'}, ${running} running`}</p>
      {kind.notices}
      {kind.dialogs}
      {removal ? (
        <button
          type='button'
          onClick={() => void removal.run()}
        >
          {`delete: ${removal.targets.map(({ name }) => name).join(', ')}`}
        </button>
      ) : null}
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
const show = (props: Shown = {}) => render(<Machines {...props} />, { wrapper: QueryClientWrapper })

it('offers to connect on the page that shows only the screen', () => {
  show({ list: true })
  const row = screen.getAllByRole('listitem')[0]
  expect(within(row).getByRole('link', { name: 'Connect — Office PC' })).toHaveAttribute(
    'href',
    `/viewer/remote/${previewRemoteDesktop.id}`
  )
})

it('is chosen like any other machine and deleted with the rest of the selection', async () => {
  vi.mocked(deleteRemoteDesktopsAction).mockResolvedValue(actionOk([actionOk(null)]))
  show({ selected: [previewRemoteDesktop.id] })
  fireEvent.click(screen.getByRole('button', { name: /^Select Office PC/ }))
  expect(toggle).toHaveBeenCalledExactlyOnceWith(previewRemoteDesktop.id)
  fireEvent.click(screen.getByRole('button', { name: 'delete: Office PC' }))
  await waitFor(() => expect(refresh).toHaveBeenCalled())
  expect(deleteRemoteDesktopsAction).toHaveBeenCalledExactlyOnceWith([previewRemoteDesktop.id])
})

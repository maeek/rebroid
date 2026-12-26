import { render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { readFilters } from '@/shared/model/machines/machine-inventory'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { DeviceGallery } from '@/shared/ui/app-icon/device-gallery'
import { previewRemoteDesktop } from '../preview-data'
import { previewRemoteDesktopInventory } from './remote-desktop-inventory-preview-data'
import { useRemoteDesktopInventory } from './use-remote-desktop-inventory'
import type { RemoteDesktopInventory } from './remote-desktop-inventory'

type Shown = { query?: string; inventory?: RemoteDesktopInventory; selecting?: boolean; list?: boolean }

/** The remote desktops the way the Machines page draws them. */
const Machines = ({ query = '', inventory = previewRemoteDesktopInventory(), selecting = false, list }: Shown) => {
  const kind = useRemoteDesktopInventory({
    inventory,
    filters: readFilters(new URLSearchParams(query)),
    userId: 'preview-owner',
    showOwner: true,
    selecting
  })
  const running = kind.all.filter(item => kind.model.running(item)).length
  return (
    <>
      <p>{`${kind.shown ? 'shown' : 'hidden'}, ${kind.failed ? 'failed' : 'read'}, ${running} running`}</p>
      {kind.notices}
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
const show = (props: Shown = {}) => render(<Machines {...props} />)
const tiles = () => screen.queryAllByRole('link', { name: /^Open / }).map(link => link.getAttribute('aria-label'))

it('describes each by protocol, address, owner and when it was opened, and never as running', () => {
  show()
  expect(screen.getByText('shown, read, 0 running')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open Office PC' })).toHaveAttribute(
    'href',
    `/machines/remote/${previewRemoteDesktop.id}`
  )
  expect(screen.getByText('Remote desktop · RDP · office.example.com:3389')).toBeInTheDocument()
  expect(screen.getByText('Remote desktop · SSH · 192.168.1.20:22 · Alex Kim')).toBeInTheDocument()
  expect(screen.getByText(/^Opened /)).toBeInTheDocument()
  expect(screen.getByText('Not opened yet')).toBeInTheDocument()
})

it('is found by name, address, protocol and owner, and by no state', () => {
  const found = (query: string) => {
    const view = show({ query })
    const names = tiles()
    view.unmount()
    return names
  }
  for (const query of ['q=office', 'q=office.example', 'q=RDP', 'owner=mine'])
    expect(found(query)).toEqual(['Open Office PC'])
  expect(found('q=alex')).toEqual(['Open Build server'])
  for (const query of ['status=running', 'status=stopped', 'source=vm', 'host=local', 'tag=ci'])
    expect(found(query)).toEqual([])
  expect(found('source=remote')).toHaveLength(2)
})

it('offers to connect on the page that shows only the screen', () => {
  show({ list: true })
  const row = screen.getAllByRole('listitem')[0]
  expect(within(row).getByRole('link', { name: 'Connect — Office PC' })).toHaveAttribute(
    'href',
    `/viewer/remote/${previewRemoteDesktop.id}`
  )
})

it('does not offer it without the permission or the stream relay, which a notice explains', () => {
  const ready = previewRemoteDesktopInventory()
  const view = show({
    list: true,
    inventory: { ...ready, abilities: remoteDesktopAbilities({ 'remote-desktops:view': true }, false) }
  })
  expect(screen.queryByRole('link', { name: /^Connect/ })).toBeNull()
  expect(screen.queryByText('Remote desktops cannot be opened')).toBeNull()
  view.unmount()

  show({ list: true, inventory: { ...ready, list: { ...ready.list, available: false } } })
  expect(screen.queryByRole('link', { name: /^Connect/ })).toBeNull()
  expect(screen.getByText('Remote desktops cannot be opened')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Office PC' })).toBeInTheDocument()
})

it('says nothing while it is hidden, and that it failed when it could not be read', () => {
  const view = show({ inventory: { status: 'hidden' } })
  expect(screen.getByText('hidden, read, 0 running')).toBeInTheDocument()
  view.unmount()
  show({ inventory: { status: 'unavailable', abilities: remoteDesktopAbilities({}, true) } })
  expect(screen.getByText('shown, failed, 0 running')).toBeInTheDocument()
})

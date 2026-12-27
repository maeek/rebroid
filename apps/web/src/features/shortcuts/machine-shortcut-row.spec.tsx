import { fireEvent, render, screen, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { MachineShortcutRow } from './machine-shortcut-row'
import type { MachineShortcut } from '@/shared/contracts/workflow-shortcut'

vi.mock('next/navigation', () => ({ usePathname: vi.fn(), useRouter: () => ({ push: vi.fn() }) }))

const shortcut: MachineShortcut = {
  id: 'shortcut',
  revision: 1,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: '',
  name: 'Maps',
  targetName: 'Maps',
  kind: 'device',
  target: { kind: 'managed', targetDeviceId: 'maps' }
}
const id = 'a0000000-0000-4000-8000-000000000001'

const show = (over: Partial<MachineShortcut> = {}) =>
  render(
    <MachineShortcutRow
      shortcut={{ ...shortcut, ...over }}
      onEdit={vi.fn()}
      onRemove={vi.fn()}
      onToggle={vi.fn()}
      selected={false}
      selecting={false}
    />
  )

beforeEach(() => {
  vi.mocked(usePathname).mockReturnValue('/machines')
})

it.each([
  ['/machines/android/maps', true],
  ['/machines/android/maps/files', true],
  ['/machines/android/maps-2', false]
])('is current on every section of its device (%s: %s)', (pathname, current) => {
  vi.mocked(usePathname).mockReturnValue(pathname)
  show()
  expect(screen.getByRole('link', { name: /Maps/, current: current ? 'page' : false })).toBeVisible()
})

it.each<[MachineShortcut['target'], string, string, string]>([
  [{ kind: 'managed', targetDeviceId: 'maps' }, '/machines/android/maps', 'Virtual device', 'MAP'],
  [{ kind: 'external', targetDeviceId: 'pixel' }, '/machines/external/pixel', 'External device', ''],
  [{ kind: 'virtual-machine', hostId: 'lab', uuid: id }, `/machines/vm/lab/${id}`, 'Virtual machine', ''],
  [{ kind: 'container-workspace', id }, `/machines/containers/${id}`, 'Container', ''],
  [{ kind: 'remote-desktop', id }, `/machines/remote/${id}`, 'Remote desktop', '']
])('opens the page of $kind and says what it is', (target, href, kind, letters) => {
  show({ target })
  const link = screen.getByRole('link', { name: `Open Maps. ${kind}` })
  expect(link).toHaveAttribute('href', href)
  expect(link).toHaveTextContent(`${letters}Maps${kind}`)
})

it('draws the icon of the machine and names it beside the name of the shortcut', () => {
  const { container } = show({
    name: 'Daily build',
    targetName: 'Build server',
    target: { kind: 'virtual-machine', hostId: 'lab', uuid: id },
    picture: { icon: 'debian', color: 'blue' }
  })
  // eslint-disable-next-line testing-library/no-node-access, testing-library/no-container -- The icon is decorative, so it has no role to query.
  expect(container.querySelector('[data-machine-icon="debian"]')).toBeInTheDocument()
  expect(screen.getByText('Virtual machine · Build server')).toBeVisible()
})

it('marks a machine that could not be read and still opens it', () => {
  show({ target: { kind: 'remote-desktop', id }, unavailable: true })
  expect(screen.getByRole('link', { name: 'Open Maps. Remote desktop · Unavailable' })).toBeVisible()
})

it('offers the same actions from the row and its button, with the removal last and apart', async () => {
  show()
  for (const open of [
    () => fireEvent.contextMenu(screen.getByRole('link', { name: /Maps/ })),
    () => fireEvent.click(screen.getByRole('button', { name: 'Actions for Maps' }))
  ]) {
    open()
    const menu = await screen.findByRole('menu', { name: 'Actions for Maps' })
    const items = within(menu).getAllByRole('menuitem')
    expect(items.map(item => item.textContent)).toEqual(['Open', 'Edit', 'Select', 'Remove'])
    const separator = within(menu).getByRole('separator')
    expect(items[2].compareDocumentPosition(separator)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(separator.compareDocumentPosition(items[3])).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(items[3]).toHaveAttribute('data-variant', 'danger')
    fireEvent.keyDown(menu, { key: 'Escape' })
    await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  }
})

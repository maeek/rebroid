import { fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PinnedConsoleContext, type DockedConsole } from '@/shared/ui/console-player/pinned-console-context'
import { withIntl } from '@/test/intl-provider'
import { VmDockedConsole } from './vm-docked-console'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

vi.mock('./vm-console', () => ({
  VmConsole: ({ variant, onPin }: { variant?: string; onPin?: () => void }) => (
    <div data-testid='console'>
      <span>variant:{variant ?? 'inline'}</span>
      {onPin ? <button onClick={onPin}>Pin console</button> : null}
    </div>
  )
}))

const detail = {
  host: { hostId: 'lab', name: 'Lab' },
  machine: { hostId: 'lab', uuid: 'u-1', name: 'build', displayName: null, state: 'running' },
  console: {}
} as unknown as VirtualMachineDetailRead
const abilities = { console: { control: true, clipboard: true } } as unknown as VirtualMachineAbilities

const page = (
  <VmDockedConsole
    hostId='lab'
    uuid='u-1'
    initial={detail}
    abilities={abilities}
  />
)

it('renders inline without a mini-player provider', () => {
  render(page)
  expect(screen.getByText('variant:inline')).toBeInTheDocument()
})

it('keeps the place of the console open in the page the server sends, and only there', () => {
  const provided = (
    <PinnedConsoleContext.Provider
      value={{ pinnedId: undefined, registerConsole: vi.fn(), unregisterConsole: vi.fn(), restore: vi.fn() }}
    >
      {page}
    </PinnedConsoleContext.Provider>
  )
  const Intl = withIntl('en')
  expect(renderToString(<Intl>{provided}</Intl>)).toContain('console-player-skeleton')
  render(<div data-testid='page'>{provided}</div>)
  expect(screen.getByTestId('page').innerHTML).not.toContain('console-player-skeleton')
})

it('registers the console with its id, link and render slot, and drops it with the page', () => {
  const registerConsole = vi.fn()
  const unregisterConsole = vi.fn()
  const view = render(
    <PinnedConsoleContext.Provider
      value={{ pinnedId: undefined, registerConsole, unregisterConsole, restore: vi.fn() }}
    >
      {page}
    </PinnedConsoleContext.Provider>
  )
  const docked = registerConsole.mock.calls.at(-1)![1] as DockedConsole
  expect(docked).toMatchObject({ id: 'vm:lab/u-1', name: 'build', canExpand: true })
  expect(docked.closedLabel('machine_stopped')).toBe('The virtual machine stopped.')

  render(docked.render({ floating: true, onClosure: vi.fn() }))
  expect(screen.getByText('variant:mini')).toBeInTheDocument()

  view.unmount()
  expect(unregisterConsole).toHaveBeenCalledWith(registerConsole.mock.calls.at(-1)![0])
})

it('offers to restore the console while it is pinned', () => {
  const restore = vi.fn()
  render(
    <PinnedConsoleContext.Provider
      value={{ pinnedId: 'vm:lab/u-1', registerConsole: vi.fn(), unregisterConsole: vi.fn(), restore }}
    >
      {page}
    </PinnedConsoleContext.Provider>
  )
  expect(screen.getByText('The console is in the mini-player')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button'))
  expect(restore).toHaveBeenCalledWith('vm:lab/u-1')
})

// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beginVirtualMachineBackupAction,
  startVirtualMachineBlockJobAction
} from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { BackupDialog, BlockJobDialog } from './storage-dialogs'
import { typeNoNumber } from './type-no-number.test-support'
import type { StorageMutation } from './use-storage-mutation'
import type { VirtualMachineStorageDisk } from '@/shared/contracts/virtual-machines'

vi.mock('@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions', () => ({
  beginVirtualMachineBackupAction: vi.fn(),
  createVirtualMachineCheckpointAction: vi.fn(),
  resizeVirtualMachineDiskAction: vi.fn(),
  startVirtualMachineBlockJobAction: vi.fn()
}))

const disk: VirtualMachineStorageDisk = {
  target: 'vda',
  device: 'disk',
  bus: 'virtio',
  source: { kind: 'file', path: '/images/a.qcow2' },
  format: 'qcow2',
  readonly: false,
  capacityBytes: 1024,
  allocationBytes: 1024,
  physicalBytes: 1024,
  backingChain: [],
  chainRevision: 'r1',
  job: null
}
const mutation = {
  pending: false,
  failure: null,
  clearFailure: vi.fn(),
  run: async (action: () => Promise<unknown>) => {
    await action()
    return false
  }
} satisfies StorageMutation
const shared = { machine: { hostId: 'lab-1', uuid: 'u' }, mutation, open: true, onOpenChange: vi.fn() }

const submit = (field: string, button: string, path: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: new RegExp(`^${field}`) }), { target: { value: path } })
  fireEvent.click(screen.getByRole('button', { name: button }))
}

beforeEach(() => vi.clearAllMocks())

describe.each([
  [
    'a backup',
    'Directory',
    'Start backup',
    () => (
      <BackupDialog
        {...shared}
        disks={[disk]}
        checkpoints={[]}
      />
    ),
    beginVirtualMachineBackupAction,
    { request: { destinationDir: '/var/backups' } },
    'Enter an absolute path below /, without “..” or control characters.'
  ],
  [
    'a disk copy',
    'Destination file',
    'Start',
    () => (
      <BlockJobDialog
        {...shared}
        disk={disk}
      />
    ),
    startVirtualMachineBlockJobAction,
    { job: { destination: { path: '/var/backups', format: 'qcow2' } } },
    'Enter the absolute path of a file, without “..” or control characters.'
  ]
])('the host path of %s', (_label, field, button, dialog, action, sent, refusal) => {
  it.each(['/', '//', '/./', 'backups', '/a/../b', '/a\tb'])('is refused in the form when it is %j', path => {
    render(dialog())
    submit(field, button, path)
    expect(screen.getByText(refusal)).toBeInTheDocument()
    expect(action).not.toHaveBeenCalled()
  })

  it('is sent without the spaces around it', () => {
    render(dialog())
    submit(field, button, ' /var/backups ')
    expect(vi.mocked(action).mock.calls[0][0]).toMatchObject(sent)
  })
})

it('keeps the directory of a backup for the next one, and nothing else', async () => {
  const backup = (open: boolean) => (
    <BackupDialog
      {...shared}
      open={open}
      disks={[disk]}
      checkpoints={[]}
    />
  )
  const directory = () => screen.getByRole('textbox', { name: /^Directory/ })
  const included = () => screen.getByRole('checkbox', { name: /^vda/ })
  const view = render(backup(true))
  fireEvent.change(directory(), { target: { value: '/var/backups' } })
  fireEvent.click(included())
  expect(included()).not.toBeChecked()
  view.rerender(backup(false))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  view.rerender(backup(true))
  expect(directory()).toHaveValue('/var/backups')
  expect(included()).toBeChecked()
})

describe('the disk job form', () => {
  const job = (open = true) => (
    <BlockJobDialog
      {...shared}
      open={open}
      disk={disk}
    />
  )
  const sent = () => vi.mocked(startVirtualMachineBlockJobAction).mock.lastCall?.[0].job
  const speed = (value: string) =>
    fireEvent.input(screen.getByRole('spinbutton', { name: /^Speed limit/ }), { target: { value } })

  it.each(['/images/', '/images/.'])('refuses the directory %s as the file of a copy', path => {
    render(job())
    submit('Destination file', 'Start', path)
    expect(
      screen.getByText('Enter the absolute path of a file, without “..” or control characters.')
    ).toBeInTheDocument()
    expect(startVirtualMachineBlockJobAction).not.toHaveBeenCalled()
  })

  it.each(['-5', '0.4', '1.5', '1000001'])('refuses the speed %s at its field', value => {
    render(job())
    speed(value)
    submit('Destination file', 'Start', '/images/copy.qcow2')
    expect(screen.getByRole('spinbutton', { name: /^Speed limit/ })).toHaveAccessibleDescription(
      /Enter a whole number from 0 to 1,000,000\./
    )
    expect(startVirtualMachineBlockJobAction).not.toHaveBeenCalled()
  })

  it('refuses a speed that is no number, even in a field that was empty', () => {
    render(job())
    const field = screen.getByRole('spinbutton', { name: /^Speed limit/ })
    typeNoNumber(field)
    submit('Destination file', 'Start', '/images/copy.qcow2')
    expect(field).toHaveAccessibleDescription(/Enter a whole number from 0 to 1,000,000\./)
    expect(startVirtualMachineBlockJobAction).not.toHaveBeenCalled()
  })

  it.each([
    ['', undefined],
    ['0', undefined],
    ['1000000', 1_000_000]
  ])('sends the speed %j as %j', (value, bandwidthMiBs) => {
    render(job())
    speed('7')
    speed(value)
    submit('Destination file', 'Start', '/images/copy.qcow2')
    expect(sent()).toMatchObject({ kind: 'copy', bandwidthMiBs })
  })

  it('starts again from qcow2 once it was closed', async () => {
    const view = render(job())
    fireEvent.click(screen.getByRole('radio', { name: 'raw' }))
    view.rerender(job(false))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    view.rerender(job())
    submit('Destination file', 'Start', '/images/again.qcow2')
    expect(sent()).toMatchObject({ destination: { path: '/images/again.qcow2', format: 'qcow2' } })
  })
})

describe('a commit', () => {
  const image = (index: number | null, name: string) => ({
    index,
    source: { kind: 'file' as const, path: `/images/${name}.qcow2` },
    format: 'qcow2'
  })
  /** libvirt's numbers do not follow the order of the images. */
  const chain = [image(3, 'c'), image(1, 'a'), image(2, 'b')]
  const withChain = (backingChain: typeof chain, chainRevision = 'r1') => ({ ...disk, backingChain, chainRevision })
  const dialog = (shown: VirtualMachineStorageDisk) => (
    <BlockJobDialog
      {...shared}
      disk={shown}
    />
  )
  const options = async (field: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: field }))
    return (await screen.findAllByRole('option')).map(option => option.textContent)
  }
  const choose = async (field: string, option: RegExp) => {
    fireEvent.click(screen.getByRole('combobox', { name: field }))
    const item = await screen.findByRole('option', { name: option })
    fireEvent.pointerDown(item)
    fireEvent.click(item)
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument())
  }
  const start = () => fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  const sent = () => vi.mocked(startVirtualMachineBlockJobAction).mock.lastCall?.[0].job
  const openCommit = (shown = withChain(chain)) => {
    const view = render(dialog(shown))
    fireEvent.click(screen.getByRole('radio', { name: 'Commit' }))
    return view
  }

  it('of the active image goes into the image directly below it and names that image', () => {
    openCommit()
    expect(screen.getByRole('combobox', { name: 'Into' })).toHaveTextContent('/images/c.qcow2')
    start()
    expect(sent()).toEqual({ kind: 'commit', active: true, base: 3, expectedChainRevision: 'r1' })
  })

  it.each([
    [/c\.qcow2/, { top: 3, base: 1 }],
    [/a\.qcow2/, { top: 1, base: 2 }]
  ])('from %s goes into the image directly below it', async (from, images) => {
    openCommit()
    await choose('Merge from', from)
    start()
    expect(sent()).toEqual({ kind: 'commit', active: false, ...images, expectedChainRevision: 'r1' })
  })

  it('offers the images below the start by their position', async () => {
    openCommit()
    await choose('Merge from', /c\.qcow2/)
    expect(await options('Into')).toEqual(['The image directly below: /images/a.qcow2', '/images/b.qcow2'])
  })

  it('goes into the chosen image', async () => {
    openCommit()
    await choose('Into', /b\.qcow2/)
    start()
    expect(sent()).toEqual({ kind: 'commit', active: true, base: 2, expectedChainRevision: 'r1' })
  })

  it('starts nothing when the image directly below cannot be named', () => {
    openCommit(withChain([image(null, 'c'), image(1, 'a')]))
    start()
    expect(startVirtualMachineBlockJobAction).not.toHaveBeenCalled()
    expect(screen.getByText('Choose an image to merge into.')).toBeInTheDocument()
  })

  it('asks to choose again when the images changed since they were chosen', async () => {
    const view = openCommit()
    await choose('Into', /b\.qcow2/)
    view.rerender(dialog(withChain([image(4, 'd'), ...chain], 'r2')))
    start()
    expect(startVirtualMachineBlockJobAction).not.toHaveBeenCalled()
    expect(
      screen.getByText('The images of the disk changed since you loaded them. Choose them again.')
    ).toBeInTheDocument()
    start()
    expect(sent()).toEqual({ kind: 'commit', active: true, base: 4, expectedChainRevision: 'r2' })
  })

  it('sends the chain with the image that flattening keeps', async () => {
    render(dialog(withChain(chain)))
    await choose('Keep images from', /a\.qcow2/)
    start()
    expect(sent()).toEqual({ kind: 'rebase', base: 1, expectedChainRevision: 'r1' })
  })
})

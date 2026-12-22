// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beginVirtualMachineBackupAction,
  startVirtualMachineBlockJobAction
} from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { BackupDialog, BlockJobDialog } from './storage-dialogs'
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
    { destinationDir: '/var/backups' }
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
    { destination: { path: '/var/backups', format: 'qcow2' } }
  ]
])('the host path of %s', (_label, field, button, dialog, action, sent) => {
  it.each(['/', 'backups', '/a/../b', '/a\tb'])('is refused in the form when it is %j', path => {
    render(dialog())
    submit(field, button, path)
    expect(screen.getByText('Enter an absolute path below /, without “..” or control characters.')).toBeInTheDocument()
    expect(action).not.toHaveBeenCalled()
  })

  it('is sent without the spaces around it', () => {
    render(dialog())
    submit(field, button, ' /var/backups ')
    expect(vi.mocked(action).mock.calls[0].at(-1)).toMatchObject(sent)
  })
})

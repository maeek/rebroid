// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { startVirtualMachineBlockJobAction } from '@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions'
import { BlockJobDialog } from './storage-dialogs'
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

beforeEach(() => vi.clearAllMocks())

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
})

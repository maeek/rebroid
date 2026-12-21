import { describe, expect, it } from 'vitest'
import { snapshotEntries, snapshotNameProblem, suggestedSnapshotName } from './snapshot-timeline'
import type { VirtualMachineSnapshot } from '@/shared/contracts/virtual-machines'

const snapshot = (name: string, parent: string | null, extra: Partial<VirtualMachineSnapshot> = {}) =>
  ({
    name,
    description: null,
    createdAtMs: 1,
    state: 'shutoff',
    parent,
    current: false,
    memory: 'none',
    disks: [],
    ...extra
  }) satisfies VirtualMachineSnapshot

describe('snapshotEntries', () => {
  it('marks a snapshot taken after a revert to an older one', () => {
    const entries = snapshotEntries([
      snapshot('c', 'a', { memory: 'internal', state: 'running' }),
      snapshot('b', 'a', { state: 'disk-snapshot' }),
      snapshot('a', null)
    ])
    expect(entries.map(entry => [entry.snapshot.name, entry.kind, entry.branchedFrom])).toEqual([
      ['c', 'live', 'a'],
      ['b', 'disks', null],
      ['a', 'off', null]
    ])
  })
})

describe('snapshot names', () => {
  it('suggests a free name from the local time', () => {
    const now = new Date(2026, 11, 21, 14, 5)
    expect(suggestedSnapshotName(now, new Set())).toBe('snapshot-20261221-1405')
    expect(suggestedSnapshotName(now, new Set(['snapshot-20261221-1405']))).toBe('snapshot-20261221-1405-2')
  })

  it('names what is wrong with a name', () => {
    const taken = new Set(['base'])
    expect(snapshotNameProblem('', taken)).toBe('required')
    expect(snapshotNameProblem('-x', taken)).toBe('invalid')
    expect(snapshotNameProblem('with space', taken)).toBe('invalid')
    expect(snapshotNameProblem('base', taken)).toBe('taken')
    expect(snapshotNameProblem('before-update.1', taken)).toBeNull()
  })
})

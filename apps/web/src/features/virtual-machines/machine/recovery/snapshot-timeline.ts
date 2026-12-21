import { snapshotNamePattern } from '@/shared/model/virtual-machines/snapshot-names'
import type { VirtualMachineSnapshot } from '@/shared/contracts/virtual-machines'

/** What a snapshot brings back: a running machine with its memory, a stopped machine, or disks alone. */
export type SnapshotKind = 'live' | 'off' | 'disks'

export const snapshotKind = (snapshot: VirtualMachineSnapshot): SnapshotKind => {
  if (snapshot.memory !== 'none') return 'live'
  if (snapshot.state === 'disk-snapshot') return 'disks'
  return 'off'
}

export interface SnapshotEntry {
  snapshot: VirtualMachineSnapshot
  kind: SnapshotKind
  /**
   * The snapshot this one was taken after, when that is not the one listed below it: the machine was reverted to an
   * older snapshot before this one was taken.
   */
  branchedFrom: string | null
}

/** The snapshots as a timeline, newest first as the orchestrator lists them. */
export const snapshotEntries = (snapshots: readonly VirtualMachineSnapshot[]): SnapshotEntry[] =>
  snapshots.map((snapshot, index) => {
    const older = snapshots[index + 1]?.name ?? null
    return {
      snapshot,
      kind: snapshotKind(snapshot),
      branchedFrom: snapshot.parent !== null && snapshot.parent !== older ? snapshot.parent : null
    }
  })

const twoDigits = (value: number) => String(value).padStart(2, '0')

/** A name for a new snapshot from the local time, such as `snapshot-20261221-1430`, that no other snapshot has. */
export const suggestedSnapshotName = (now: Date, taken: ReadonlySet<string>) => {
  const date = `${now.getFullYear()}${twoDigits(now.getMonth() + 1)}${twoDigits(now.getDate())}`
  const stamp = `${date}-${twoDigits(now.getHours())}${twoDigits(now.getMinutes())}`
  const base = `snapshot-${stamp}`
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

type SnapshotNameProblem = 'required' | 'invalid' | 'taken'

export const snapshotNameProblem = (name: string, taken: ReadonlySet<string>): SnapshotNameProblem | null => {
  if (name === '') return 'required'
  if (!snapshotNamePattern.test(name)) return 'invalid'
  if (taken.has(name)) return 'taken'
  return null
}

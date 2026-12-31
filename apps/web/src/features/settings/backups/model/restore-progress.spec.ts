import { describe, expect, it } from 'vitest'
import { nextRestoreProgress, type RestoreProgress } from './restore-progress'

const restarting: RestoreProgress = { phase: 'restarting' }
const blocker = {
  machine: { kind: 'android' as const, id: 'pixel', name: 'Pixel' },
  message: 'The device did not stop.',
  notRestarted: []
}

describe('nextRestoreProgress', () => {
  it('is back once the console answers after the restart', () => {
    expect(nextRestoreProgress(restarting, { kind: 'unreachable' })).toEqual(restarting)
    expect(nextRestoreProgress(restarting, { kind: 'status', status: { state: 'restarting' } })).toEqual(restarting)
    expect(nextRestoreProgress(restarting, { kind: 'signed-out' })).toEqual({ phase: 'back' })
    expect(nextRestoreProgress(restarting, { kind: 'status', status: { state: 'idle' } })).toEqual({ phase: 'back' })
  })

  it('stays finished', () => {
    expect(nextRestoreProgress({ phase: 'back' }, { kind: 'unreachable' })).toEqual({ phase: 'back' })
    expect(
      nextRestoreProgress({ phase: 'blocked', blockedBy: blocker }, { kind: 'status', status: { state: 'idle' } })
    ).toEqual({ phase: 'blocked', blockedBy: blocker })
  })
})

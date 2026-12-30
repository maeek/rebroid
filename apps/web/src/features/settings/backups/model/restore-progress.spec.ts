import { describe, expect, it } from 'vitest'
import { nextRestoreProgress, type RestoreProgress } from './restore-progress'

const quiescing: RestoreProgress = { phase: 'quiescing' }
const restarting: RestoreProgress = { phase: 'restarting' }
const blocker = {
  machine: { kind: 'android' as const, id: 'pixel', name: 'Pixel' },
  message: 'The device did not stop.',
  notRestarted: []
}

describe('nextRestoreProgress', () => {
  it('waits while devices stop, then follows Rebroid into its restart', () => {
    expect(nextRestoreProgress(quiescing, { kind: 'status', status: { state: 'quiescing' } })).toEqual(quiescing)
    expect(nextRestoreProgress(quiescing, { kind: 'status', status: { state: 'restarting' } })).toEqual(restarting)
  })

  it('treats a console that stops answering or signs out while devices stop as the restart', () => {
    expect(nextRestoreProgress(quiescing, { kind: 'unreachable' })).toEqual(restarting)
    expect(nextRestoreProgress(quiescing, { kind: 'signed-out' })).toEqual(restarting)
  })

  it('reports what stopped an abandoned restore', () => {
    expect(nextRestoreProgress(quiescing, { kind: 'status', status: { state: 'idle', blockedBy: blocker } })).toEqual({
      phase: 'blocked',
      blockedBy: blocker
    })
  })

  it('is back once the console answers after the restart', () => {
    expect(nextRestoreProgress(restarting, { kind: 'unreachable' })).toEqual(restarting)
    expect(nextRestoreProgress(restarting, { kind: 'status', status: { state: 'restarting' } })).toEqual(restarting)
    expect(nextRestoreProgress(restarting, { kind: 'signed-out' })).toEqual({ phase: 'back' })
    expect(nextRestoreProgress(restarting, { kind: 'status', status: { state: 'idle' } })).toEqual({ phase: 'back' })
  })

  it('counts an idle orchestrator without a blocker as already restarted', () => {
    expect(nextRestoreProgress(quiescing, { kind: 'status', status: { state: 'idle' } })).toEqual({ phase: 'back' })
  })

  it('stays finished', () => {
    expect(nextRestoreProgress({ phase: 'back' }, { kind: 'unreachable' })).toEqual({ phase: 'back' })
    expect(
      nextRestoreProgress({ phase: 'blocked', blockedBy: blocker }, { kind: 'status', status: { state: 'idle' } })
    ).toEqual({ phase: 'blocked', blockedBy: blocker })
  })
})

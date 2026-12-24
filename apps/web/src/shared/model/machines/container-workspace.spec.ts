import { expect, it } from 'vitest'
import { containerWorkspaceCondition, containerWorkspaceSwitch } from './container-workspace'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

type State = ContainerWorkspace['state']
const calm = { pull: null, problem: null, stopsAt: null }
const pull = { phase: 'transferring-layers', layersDone: 1, layersTotal: 4 } as const
const problem = { code: 'internal', message: 'Failed.' }

it.each([
  [{ state: 'running' }, 'running'],
  [{ state: 'running', stopsAt: '2026-12-24T10:00:00.000Z' }, 'stoppingSoon'],
  [{ state: 'running', problem }, 'running'],
  [{ state: 'starting' }, 'starting'],
  [{ state: 'starting', pull }, 'downloading'],
  [{ state: 'stopped' }, 'stopped'],
  [{ state: 'stopped', problem }, 'failed'],
  [{ state: 'stopping' }, 'stopping'],
  [{ state: 'removing' }, 'removing'],
  [{ state: 'unknown' }, 'unknown'],
  [{ state: 'hibernating' as State }, 'unknown']
] as const)('reads %o as %s', (observed, condition) => {
  expect(containerWorkspaceCondition({ ...calm, ...observed })).toBe(condition)
})

it('starts what is stopped, stops what runs or starts, and leaves the rest alone', () => {
  const change = (state: State) => containerWorkspaceSwitch({ state })
  expect(change('stopped')).toBe('start')
  expect([change('running'), change('starting')]).toEqual(['stop', 'stop'])
  expect([change('stopping'), change('removing'), change('unknown')]).toEqual([null, null, null])
})

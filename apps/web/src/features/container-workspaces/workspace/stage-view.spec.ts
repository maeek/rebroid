import { expect, it } from 'vitest'
import { stageView } from './stage-view'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

type State = ContainerWorkspace['state']
const calm = {
  trouble: null,
  withdrawn: false,
  unreadable: false,
  firewallMissing: false,
  mayOpen: true,
  onScreen: false
}
const template = { id: 'template', name: 'Firefox' }
const pull = { phase: 'contacting-registry', layersDone: 0, layersTotal: 0 } as const
const view = (state: State, context: Partial<Parameters<typeof stageView>[1]> = {}) =>
  stageView({ state, pull: null, template }, { ...calm, ...context })

it('shows the screen of a running workspace only to an account that may open it', () => {
  expect(view('running')).toBe('screen')
  expect(view('running', { mayOpen: false })).toBe('noAccess')
})

it('names every state in between', () => {
  expect(stageView({ state: 'starting', pull, template }, calm)).toBe('downloading')
  expect(
    (['starting', 'stopping', 'removing', 'unknown', 'hibernating' as State] as const).map(state => view(state))
  ).toEqual(['starting', 'stopping', 'removing', 'unknown', 'unknown'])
})

it('keeps the screen of a workspace that ran while the engine is silent', () => {
  expect(view('unknown', { onScreen: true })).toBe('screen')
  expect(view('unknown', { onScreen: true, mayOpen: false })).toBe('unknown')
  expect(view('stopping', { onScreen: true })).toBe('stopping')
})

it.each([
  ['workspace_needs_firewall', 'firewallNeeded'],
  ['workspace_not_running', 'stoppedByItself'],
  ['workspace_count_reached', 'limitReached'],
  ['workspace_limit_reached', 'limitReached'],
  ['open_machine_quota_exceeded', 'limitReached'],
  ['workspace_template_unavailable', 'withdrawn'],
  ['workspace_template_unfit', 'failed'],
  ['workspace_host_memory', 'failed'],
  [null, 'failed']
])('says why a stopped workspace does not run after %s', (code, expected) => {
  expect(view('stopped', { trouble: { code } })).toBe(expected)
})

it('names a missing firewall before a start is refused for it', () => {
  expect(view('stopped')).toBe('stopped')
  expect(view('stopped', { firewallMissing: true })).toBe('firewallNeeded')
  expect(view('running', { firewallMissing: true })).toBe('screen')
})

it('says first that it cannot start again, whatever ended it', () => {
  const trouble = { code: 'workspace_not_running' }
  expect(view('stopped', { withdrawn: true, trouble })).toBe('withdrawn')
  expect(view('stopped', { unreadable: true, trouble })).toBe('templateUnreadable')
  expect(stageView({ state: 'stopped', pull: null, template: null }, { ...calm, withdrawn: true, trouble })).toBe(
    'templateDeleted'
  )
  expect(view('running', { withdrawn: true })).toBe('screen')
})

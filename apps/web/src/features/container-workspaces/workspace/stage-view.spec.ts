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
const here = { template, keepsHome: true, server: { state: 'ready' } } as const
const view = (state: State, context: Partial<Parameters<typeof stageView>[1]> = {}) =>
  stageView({ ...here, state, pull: null }, { ...calm, ...context })

it('names every state in between', () => {
  expect(stageView({ ...here, state: 'starting', pull }, calm)).toBe('downloading')
  expect(
    (['starting', 'stopping', 'removing', 'unknown', 'hibernating' as State] as const).map(state => view(state))
  ).toEqual(['starting', 'stopping', 'removing', 'unknown', 'unknown'])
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

it('says when its server is away or gone', () => {
  const on = (state: State, server: ContainerWorkspace['server']['state'], keepsHome = true) =>
    stageView({ ...here, keepsHome, state, pull: null, server: { state: server } }, calm)
  expect(on('unknown', 'away')).toBe('serverAway')
  expect(on('stopped', 'removed')).toBe('serverRemoved')
  // Without files it starts anywhere.
  expect(on('stopped', 'removed', false)).toBe('stopped')
})

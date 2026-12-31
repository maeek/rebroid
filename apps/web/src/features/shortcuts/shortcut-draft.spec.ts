import { describe, expect, it } from 'vitest'
import {
  canSaveShortcutDraft,
  initialShortcutDraft,
  noScreens,
  shortcutDraftInput,
  shortcutDraftReducer,
  type OpenableScreens
} from './shortcut-draft'
import type { WorkflowRunTargets } from '@/shared/contracts/automation'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

type Workflow = WorkflowRunTargets['workflows'][number]
const workflow = (id: string, name: string, extra: Partial<Workflow> = {}) =>
  ({ id, name, machineInputs: [{ key: 'machine', type: 'android' }], ...extra }) as Workflow
const onServers = { machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }] }
const onWorkspaces = { machineInputs: [{ key: 'machine', type: 'container-workspace' as const }] }
const onContainers = { machineInputs: [{ key: 'machine', type: 'docker' as const }] }
const workflows = [workflow('a', 'Show card'), workflow('b', 'Check parking'), workflow('c', 'Start server', onServers)]

const machines = {
  container: { kind: 'container', id: 'web', containerId: 'c1', name: 'web' },
  'container-workspace': { kind: 'container-workspace', id: 'w1', name: 'Firefox' },
  'virtual-machine': { kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }
} as const

describe('shortcutDraftReducer', () => {
  it('names the shortcut after the workflow until the person renames it', () => {
    let draft = shortcutDraftReducer(initialShortcutDraft(), { type: 'select-workflow', id: 'a', workflows })
    expect(draft).toMatchObject({ workflow: 'a', name: 'Show card', dirty: true })
    draft = shortcutDraftReducer(draft, { type: 'select-workflow', id: 'b', workflows })
    expect(draft.name).toBe('Check parking')
    draft = shortcutDraftReducer(draft, { type: 'edit', fields: { name: 'Mine' } })
    draft = shortcutDraftReducer(draft, { type: 'select-workflow', id: 'a', workflows })
    expect(draft.name).toBe('Mine')
  })
})

describe('shortcutDraftInput', () => {
  const target = { kind: 'managed' as const, id: 'app', name: 'App' }

  it('keeps input settings of the current revision only', () => {
    const draft = {
      ...initialShortcutDraft(),
      name: ' Card ',
      workflow: 'a',
      settings: { revision: 1, textValues: { code: '1' }, askBeforeRun: true }
    }
    const inputs = [{ key: 'code', type: 'text' }] as Workflow['inputs']
    expect(
      shortcutDraftInput(draft, workflow('a', 'Card', { inputs, inputRevision: 2 }), target, noScreens)
    ).toMatchObject({
      name: 'Card',
      inputSettings: { revision: 2, textValues: {}, askBeforeRun: false },
      target: { profile: { binding: 'current' }, startPolicy: 'require-running' }
    })
  })

  it('requires a profile name for a named profile', () => {
    const draft = { ...initialShortcutDraft(), name: 'Card', binding: 'persistent' as const, profileName: ' ' }
    expect(canSaveShortcutDraft(draft, workflows[0], target)).toBe(false)
    expect(canSaveShortcutDraft(draft, workflows[0], { ...target, kind: 'external' })).toBe(true)
  })

  type HostedTarget = Extract<WorkflowShortcutInput['target'], { kind: keyof typeof machines }>
  it.each<[string, Workflow, HostedTarget, OpenableScreens, WorkflowShortcutInput['presentation']]>([
    [
      'a virtual machine and its console',
      workflows[2],
      { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
      { console: true, container: false },
      'open-viewer-on-success'
    ],
    [
      'a virtual machine without a console the account may not open',
      workflows[2],
      { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
      { console: false, container: true },
      'stay-here'
    ],
    [
      'a container, which has nothing to open',
      workflow('d', 'Restart', onContainers),
      { kind: 'container', name: 'web', id: 'c1' },
      { console: true, container: true },
      'stay-here'
    ],
    [
      'a container workspace and its screen',
      workflow('e', 'Sign in', onWorkspaces),
      { kind: 'container-workspace', id: 'w1' },
      { console: false, container: true },
      'open-viewer-on-success'
    ],
    [
      'a container workspace without a screen the account may not open',
      workflow('e', 'Sign in', onWorkspaces),
      { kind: 'container-workspace', id: 'w1' },
      { console: true, container: false },
      'stay-here'
    ]
  ])('names %s', (_, selected, saved, openable, presentation) => {
    const draft = { ...initialShortcutDraft(), workflow: selected.id, name: 'Mine', openViewer: true }
    const machine = machines[saved.kind]
    expect(shortcutDraftInput(draft, selected, machine, openable)).toEqual({
      name: 'Mine',
      automationId: selected.id,
      presentation,
      target: saved
    })
    expect(initialShortcutDraft({ name: '', automationId: '', presentation, target: saved }).machine).toMatchObject({
      kind: machine.kind,
      id: machine.id
    })
  })
})

import { describe, expect, it } from 'vitest'
import { canSaveShortcutDraft, initialShortcutDraft, shortcutDraftInput, shortcutDraftReducer } from './shortcut-draft'
import type { WorkflowRunTargets } from '@/shared/contracts/automation'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

type Workflow = WorkflowRunTargets['workflows'][number]
const workflow = (id: string, name: string, extra: Partial<Workflow> = {}) =>
  ({ id, name, machineInputs: [{ key: 'machine', type: 'android' }], ...extra }) as Workflow
const onServers = { machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }] }
const onContainers = { machineInputs: [{ key: 'machine', type: 'docker' as const }] }
const workflows = [workflow('a', 'Show card'), workflow('b', 'Check parking'), workflow('c', 'Start server', onServers)]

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

  it('drops the machine only for a workflow of another type', () => {
    const machine = { kind: 'managed' as const, id: 'app' }
    const draft = { ...initialShortcutDraft(), workflow: 'a', machine }
    expect(shortcutDraftReducer(draft, { type: 'select-workflow', id: 'b', workflows }).machine).toBe(machine)
    expect(shortcutDraftReducer(draft, { type: 'select-workflow', id: 'c', workflows }).machine).toBeUndefined()
  })

  it('keeps a machine that fits when the saved workflow is gone', () => {
    const machine = { kind: 'managed' as const, id: 'app' }
    const draft = { ...initialShortcutDraft(), workflow: 'deleted', machine }
    expect(shortcutDraftReducer(draft, { type: 'select-workflow', id: 'b', workflows }).machine).toBe(machine)
    expect(shortcutDraftReducer(draft, { type: 'select-workflow', id: 'c', workflows }).machine).toBeUndefined()
  })

  it('does not end a cut name in half an emoji', () => {
    const long = [workflow('a', `${'x'.repeat(59)}\u{1f680}`)]
    const draft = shortcutDraftReducer(initialShortcutDraft(), { type: 'select-workflow', id: 'a', workflows: long })
    expect(draft.name).toBe('x'.repeat(59))
  })

  it('drops saved inputs only when the workflow changes', () => {
    const settings = { revision: 1, textValues: { code: '1' }, askBeforeRun: false }
    const draft = { ...initialShortcutDraft(), workflow: 'a', settings }
    expect(shortcutDraftReducer(draft, { type: 'select-workflow', id: 'a', workflows }).settings).toBe(settings)
    expect(shortcutDraftReducer(draft, { type: 'select-workflow', id: 'b', workflows }).settings).toBeUndefined()
  })
})

describe('shortcutDraftInput', () => {
  const target = { kind: 'managed' as const, id: 'app', name: 'App' }

  it('round-trips a pinned managed shortcut', () => {
    const input = {
      name: 'Show card',
      automationId: 'a',
      presentation: 'open-viewer-on-success' as const,
      target: {
        kind: 'managed' as const,
        targetDeviceId: 'app',
        startPolicy: 'start-if-needed' as const,
        profile: { binding: 'pinned' as const, profileMode: 'persistent' as const, profileName: 'work' }
      }
    }
    expect(shortcutDraftInput(initialShortcutDraft(input), workflows[0], target, false)).toEqual(input)
  })

  it('keeps input settings of the current revision only', () => {
    const draft = {
      ...initialShortcutDraft(),
      name: ' Card ',
      workflow: 'a',
      settings: { revision: 1, textValues: { code: '1' }, askBeforeRun: true }
    }
    const inputs = [{ key: 'code', type: 'text' }] as Workflow['inputs']
    expect(shortcutDraftInput(draft, workflow('a', 'Card', { inputs, inputRevision: 2 }), target, false)).toMatchObject(
      {
        name: 'Card',
        inputSettings: { revision: 2, textValues: {}, askBeforeRun: false },
        target: { profile: { binding: 'current' }, startPolicy: 'require-running' }
      }
    )
  })

  it('requires a profile name for a named profile', () => {
    const draft = { ...initialShortcutDraft(), name: 'Card', binding: 'persistent' as const, profileName: ' ' }
    expect(canSaveShortcutDraft(draft, workflows[0], target)).toBe(false)
    expect(canSaveShortcutDraft(draft, workflows[0], { ...target, kind: 'external' })).toBe(true)
  })

  it.each<[string, Workflow, WorkflowShortcutInput['target'], boolean, WorkflowShortcutInput['presentation']]>([
    [
      'a virtual machine and its console',
      workflows[2],
      { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
      true,
      'open-viewer-on-success'
    ],
    [
      'a virtual machine without a console the account may not open',
      workflows[2],
      { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
      false,
      'stay-here'
    ],
    [
      'a container, which has nothing to open',
      workflow('d', 'Restart', onContainers),
      { kind: 'container', name: 'web', id: 'c1' },
      true,
      'stay-here'
    ]
  ])('names %s', (_, selected, saved, canOpenConsole, presentation) => {
    const draft = { ...initialShortcutDraft(), workflow: selected.id, name: 'Mine', openViewer: true }
    const machine =
      saved.kind === 'container'
        ? { kind: saved.kind, id: 'web', containerId: 'c1', name: 'web' }
        : { kind: 'virtual-machine' as const, hostId: 'lab', id: 'uuid', name: 'Build server', icon: null }
    expect(shortcutDraftInput(draft, selected, machine, canOpenConsole)).toEqual({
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

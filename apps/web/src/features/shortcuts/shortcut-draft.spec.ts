import { describe, expect, it } from 'vitest'
import { canSaveShortcutDraft, initialShortcutDraft, shortcutDraftInput, shortcutDraftReducer } from './shortcut-draft'
import type { ShortcutOptions } from '@/shared/contracts/workflow-shortcut'

type Workflow = ShortcutOptions['workflows'][number]
const workflow = (id: string, name: string, extra: Partial<Workflow> = {}) =>
  ({ id, name, machineInputs: [{ key: 'machine', type: 'android' }], ...extra }) as Workflow
const workflows = [workflow('a', 'Show card'), workflow('b', 'Check parking')]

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
    expect(shortcutDraftInput(initialShortcutDraft(input), workflows[0], target)).toEqual(input)
  })

  it('keeps input settings of the current revision only', () => {
    const draft = {
      ...initialShortcutDraft(),
      name: ' Card ',
      workflow: 'a',
      settings: { revision: 1, textValues: { code: '1' }, askBeforeRun: true }
    }
    const inputs = [{ key: 'code', type: 'text' }] as Workflow['inputs']
    expect(shortcutDraftInput(draft, workflow('a', 'Card', { inputs, inputRevision: 2 }), target)).toMatchObject({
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

  it('does not save a workflow that only virtual machines can run', () => {
    const draft = { ...initialShortcutDraft(), name: 'Start server' }
    expect(canSaveShortcutDraft(draft, workflows[0], target)).toBe(true)
    expect(
      canSaveShortcutDraft(
        draft,
        { ...workflows[0], machineInputs: [{ key: 'machine', type: 'virtual-machine' }] },
        target
      )
    ).toBe(false)
  })
})

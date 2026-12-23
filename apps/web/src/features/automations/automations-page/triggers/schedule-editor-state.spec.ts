import { describe, expect, it } from 'vitest'
import { newTriggerFormState } from './automation-triggers-page-model'
import { initialScheduleEditorState, scheduleEditorReducer } from './schedule-editor-state'
import { pruneObservedTriggerRuns } from './use-schedule-mutations'
import type { AutomationRun, AutomationTrigger } from '@/shared/contracts/automation'

describe('scheduleEditorReducer', () => {
  const opened = scheduleEditorReducer(initialScheduleEditorState, {
    type: 'open',
    form: newTriggerFormState({
      naming: { named: (workflow, target) => `${workflow} on ${target}`, untitled: 'New workflow schedule' },
      automation: undefined,
      machine: undefined
    })
  })

  it('closes an unchanged draft without asking', () => {
    expect(scheduleEditorReducer(opened, { type: 'request-open-change', open: false })).toMatchObject({
      open: false,
      discardOpen: false
    })
  })

  it('asks before discarding an edited draft and keeps it until the dialog has closed', () => {
    const edited = scheduleEditorReducer(opened, { type: 'update', update: form => ({ ...form, name: 'Nightly' }) })
    const asking = scheduleEditorReducer(edited, { type: 'request-open-change', open: false })
    expect(asking).toMatchObject({ open: true, discardOpen: true })
    const closed = scheduleEditorReducer(asking, { type: 'close' })
    expect(closed).toMatchObject({ open: false, discardOpen: false, form: { name: 'Nightly' } })
    expect(scheduleEditorReducer(closed, { type: 'closed' }).form).toBeNull()
  })

  it('treats missing and empty optional fields as unchanged', () => {
    const edited = scheduleEditorReducer(opened, {
      type: 'update',
      update: form => ({ ...form, inputs: {}, configuredSecrets: [], secretChanges: {} })
    })
    expect(scheduleEditorReducer(edited, { type: 'request-open-change', open: false }).discardOpen).toBe(false)
  })
})

describe('pruneObservedTriggerRuns', () => {
  const run = { id: 'run-1', createdAt: '2026-12-11T10:00:00.000Z' } as AutomationRun
  const receipts = new Map([['a', run]])

  it('keeps receipts the list has not caught up with', () => {
    const triggers = [{ id: 'a', lastRunAt: '2026-12-11T09:00:00.000Z' }] as AutomationTrigger[]
    expect(pruneObservedTriggerRuns(receipts, triggers)).toBe(receipts)
  })

  it('drops a receipt once the list shows that run or a newer one', () => {
    expect(pruneObservedTriggerRuns(receipts, [{ id: 'a', lastRunId: 'run-1' }] as AutomationTrigger[]).size).toBe(0)
    const newer = [{ id: 'a', lastRunAt: '2026-12-11T11:00:00.000Z' }] as AutomationTrigger[]
    expect(pruneObservedTriggerRuns(receipts, newer).has('a')).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import {
  applyTriggerMachine,
  applyTriggerWorkflow,
  editTriggerFormState,
  newTriggerFormState,
  triggerFormUpdatePayload
} from './automation-triggers-page-model'
import type { ScheduleMachine } from './automation-trigger-types'
import type { ScheduleNaming } from './automation-triggers-page-model'
import type { AutomationOption, AutomationTrigger } from '@/shared/contracts/automation'

const naming: ScheduleNaming = {
  named: (workflow: string, target: string) => `${workflow} on ${target}`,
  untitled: 'New workflow schedule'
}

const automation: AutomationOption = {
  id: 'automation-1',
  name: 'Daily smoke test',
  machineInputs: [{ key: 'machine', type: 'android' }],
  description: null,
  tags: [],
  topLevelStepCount: 0
}

type Storage = { profileMode?: 'persistent' | 'temporary'; profileName?: string }
const device = (id = 'app-1', name = 'Pixel 9', storage: Storage = {}): ScheduleMachine =>
  ({
    kind: 'managed',
    id,
    name,
    app: {
      kind: 'managed',
      id,
      name,
      storage: { profileMode: 'persistent', profileName: 'default', savedProfiles: [], ...storage }
    }
  }) as unknown as ScheduleMachine

const trigger = (id = 'trigger-1', overrides: Partial<AutomationTrigger> = {}): AutomationTrigger =>
  ({
    id,
    name: 'Morning run',
    automationId: 'automation-1',
    targetDeviceId: 'app-1',
    target: { kind: 'device', id: 'app-1' },
    profileMode: null,
    profileName: null,
    enabled: true,
    tags: ['smoke'],
    triggerType: 'schedule',
    triggerConfig: {
      cronExpression: '0 9 * * *',
      startPolicy: 'require-running'
    },
    lastRunAt: null,
    nextRunAt: null,
    lastStatus: 'never_run',
    lastError: null,
    ...overrides
  }) as unknown as AutomationTrigger

describe('automation triggers page model', () => {
  it('applies the managed startup default after choosing a device and preserves explicit managed settings', () => {
    const external: ScheduleMachine = { kind: 'external', id: 'phone', name: 'Phone' }
    const empty = newTriggerFormState({ naming, automation, machine: undefined })
    expect(empty.target).toBeNull()
    const managed = applyTriggerMachine(naming, empty, device())
    expect(managed.startPolicy).toBe('start-if-needed')
    const optedOut = { ...managed, startPolicy: 'require-running' as const }
    expect(applyTriggerMachine(naming, optedOut, device('app-2')).startPolicy).toBe('require-running')
    const phone = applyTriggerMachine(naming, managed, external)
    expect(phone.startPolicy).toBe('require-running')
    expect(applyTriggerMachine(naming, phone, device()).startPolicy).toBe('start-if-needed')
  })

  it('hydrates edit form state from trigger data and app defaults', () => {
    expect(
      editTriggerFormState({
        trigger: trigger(),
        machine: device()
      })
    ).toMatchObject({
      id: 'trigger-1',
      name: 'Morning run',
      automationId: 'automation-1',
      target: { kind: 'device', id: 'app-1' },
      profileMode: 'persistent',
      profileName: 'default',
      enabled: true,
      tags: ['smoke'],
      startPolicy: 'require-running'
    })
  })

  it('sends only explicitly edited secret values', () => {
    const baseline = editTriggerFormState({
      trigger: trigger('saved', { configuredSecrets: ['pin'], inputRevision: 4 }),
      machine: device()
    })
    expect(triggerFormUpdatePayload({ ...baseline, name: 'Renamed' }, baseline)).toEqual({
      name: 'Renamed',
      inputRevision: 4
    })
    expect(triggerFormUpdatePayload({ ...baseline, secretChanges: { pin: '  new  ' } }, baseline)).toEqual({
      inputRevision: 4,
      secretChanges: { pin: '  new  ' }
    })
    expect(triggerFormUpdatePayload({ ...baseline, secretChanges: { pin: null } }, baseline)).toEqual({
      inputRevision: 4,
      secretChanges: { pin: null }
    })
  })

  it('keeps an automatically suggested name in sync without overwriting custom or saved names', () => {
    const pixel = device()
    const original = newTriggerFormState({ naming, automation, machine: pixel })
    const next = { ...automation, id: 'workflow-2', name: 'Evening check' }
    expect(applyTriggerWorkflow(naming, original, next, automation, pixel, pixel).name).toBe('Evening check on Pixel 9')
    expect(
      applyTriggerWorkflow(naming, { ...original, name: 'My schedule' }, next, automation, pixel, pixel).name
    ).toBe('My schedule')
    expect(applyTriggerWorkflow(naming, { ...original, id: 'saved' }, next, automation, pixel, pixel).name).toBe(
      original.name
    )
    expect(applyTriggerMachine(naming, original, device('app-2', 'Tablet'), automation, device()).name).toBe(
      'Daily smoke test on Tablet'
    )
  })
})

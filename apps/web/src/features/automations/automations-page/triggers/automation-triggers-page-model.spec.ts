import { describe, expect, it } from 'vitest'
import { defaultSchedule } from '@/shared/model/automation-schedule'
import { buildAutomationGridHref } from '../shared/grid-query-utils'
import {
  applyTriggerMachine,
  applyTriggerWorkflow,
  defaultTriggerName,
  editTriggerFormState,
  newTriggerFormState,
  triggerFormSavePayload,
  triggerFormUpdatePayload
} from './automation-triggers-page-model'
import type { ScheduleMachine, TriggerFormState } from './automation-trigger-types'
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
  it('creates default form state from the selected workflow and device', () => {
    expect(newTriggerFormState({ naming, automation, machine: device() })).toMatchObject({
      name: 'Daily smoke test on Pixel 9',
      automationId: 'automation-1',
      target: { kind: 'device', id: 'app-1' },
      profileMode: 'persistent',
      profileName: 'default',
      enabled: true,
      tags: [],
      schedule: defaultSchedule,
      startPolicy: 'start-if-needed'
    })
    expect(defaultTriggerName(naming, undefined, undefined)).toBe('New workflow schedule')
  })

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

  it('updates target application profile defaults in an existing form', () => {
    const form = newTriggerFormState({ naming, automation, machine: device('app-1') })
    const next = device('app-2', 'Tablet', { profileMode: 'temporary', profileName: 'qa' })

    expect(applyTriggerMachine(naming, form, next)).toMatchObject({
      target: { kind: 'device', id: 'app-2' },
      profileMode: 'temporary',
      profileName: 'qa'
    })
  })

  it('keeps the settings of the machine when only the workflow changes', () => {
    const pixel = device()
    const form = {
      ...newTriggerFormState({ naming, automation, machine: pixel }),
      profileName: 'qa',
      startPolicy: 'require-running' as const
    }
    const next = { ...automation, id: 'workflow-2' }
    expect(applyTriggerWorkflow(naming, form, next, automation, pixel, pixel)).toMatchObject({
      automationId: 'workflow-2',
      target: { kind: 'device', id: 'app-1' },
      profileName: 'qa',
      startPolicy: 'require-running'
    })
    expect(applyTriggerWorkflow(naming, form, next, automation, undefined, pixel).target).toBeNull()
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

  it('builds save payloads with normalized names and profile fallback', () => {
    const form: TriggerFormState = {
      ...newTriggerFormState({ naming, automation, machine: device() }),
      name: '  Trim me  ',
      profileName: '   '
    }

    expect(triggerFormSavePayload(form)).toMatchObject({
      name: 'Trim me',
      automationId: 'automation-1',
      target: { kind: 'device', id: 'app-1' },
      profileName: 'default',
      triggerType: 'schedule',
      triggerConfig: {
        startPolicy: 'start-if-needed'
      }
    })
  })

  it('sends only the edited schedule setting', () => {
    const baseline = editTriggerFormState({ trigger: trigger(), machine: device() })
    expect(triggerFormUpdatePayload({ ...baseline, startPolicy: 'start-if-needed' }, baseline)).toEqual({
      triggerConfig: { startPolicy: 'start-if-needed' }
    })
    expect(triggerFormUpdatePayload({ ...baseline, schedule: defaultSchedule }, baseline)).toEqual({
      triggerConfig: { cronExpression: '0 3 * * *' }
    })
  })

  it('hydrates, trims, and explicitly clears the optional description', () => {
    const form = editTriggerFormState({
      trigger: trigger('a', { description: 'Morning stock check' }),
      machine: device()
    })
    expect(form.description).toBe('Morning stock check')
    expect(triggerFormSavePayload({ ...form, description: '  Updated notes  ' }).description).toBe('Updated notes')
    expect(triggerFormSavePayload({ ...form, description: '  ' }).description).toBeNull()
    expect(newTriggerFormState({ naming, automation, machine: device() }).description).toBe('')
  })

  it('builds compact trigger grid hrefs', () => {
    expect(
      buildAutomationGridHref('/automations/schedules', {
        gridQuery: {
          q: 'smoke',
          tag: 'nightly',
          targetDeviceId: 'app-1',
          enabled: undefined,
          status: undefined,
          lastRun: 'all',
          sort: 'updatedAt:desc',
          page: 4,
          pageSize: 50
        },
        pageSize: 50,
        patch: { q: '', enabled: 'true', page: 1 }
      })
    ).toBe(
      '/automations/schedules?tag=nightly&targetDeviceId=app-1&enabled=true&sort=updatedAt%3Adesc&page=1&pageSize=50'
    )
  })

  it('removes cleared filters from the URL while keeping unrelated state', () => {
    const url = new URL(
      buildAutomationGridHref('/automations/schedules', {
        gridQuery: {
          q: 'night',
          tag: 'nightly',
          targetDeviceId: 'app-1',
          enabled: 'true',
          status: 'failed',
          lastRun: '7d'
        },
        pageSize: 20,
        patch: {
          tag: undefined,
          targetDeviceId: undefined,
          enabled: undefined,
          status: undefined,
          lastRun: undefined,
          page: 1
        }
      }),
      'https://rebroid.test'
    )
    expect([...url.searchParams.keys()]).toEqual(['q', 'page', 'pageSize'])
    expect(url.searchParams.get('q')).toBe('night')
  })
})

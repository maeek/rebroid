import { describe, expect, it } from 'vitest'
import {
  backupsAtAGlance,
  fullest,
  inventoryAtAGlance,
  machinesAtAGlance,
  mainModel,
  maintenanceAtAGlance
} from './glance-facts'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'
import type { BackupsOverview } from '@/shared/contracts/backups'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'
import type { HostReadStatus, VirtualMachineList } from '@/shared/contracts/virtual-machines'

const task = (fields: Partial<ScheduledTask>) =>
  ({
    enabled: true,
    predefinedKey: null,
    name: 'Task',
    nextRunAt: null,
    lastStatus: 'success',
    ...fields
  }) as ScheduledTask

const host = (state: HostReadStatus['state']) => ({ state }) as HostReadStatus

describe('maintenance tasks at a glance', () => {
  it('takes the task that runs next and leaves out paused ones', () => {
    const tasks = [
      task({ name: 'Later', nextRunAt: '2026-12-31T03:00:00.000Z' }),
      task({ name: 'Next', predefinedKey: 'next', nextRunAt: '2026-12-30T03:00:00.000Z' }),
      task({ name: 'Paused', enabled: false, nextRunAt: '2026-12-29T03:00:00.000Z', lastStatus: 'failed' })
    ]
    expect(maintenanceAtAGlance(tasks)).toEqual({
      failed: 1,
      next: { key: 'next', name: 'Next', at: '2026-12-30T03:00:00.000Z' }
    })
  })

  it('has no next run when nothing is scheduled', () => {
    expect(maintenanceAtAGlance([task({})])).toEqual({ failed: 0, next: null })
  })
})

describe('backups at a glance', () => {
  const overview = (jobs: { status: string; createdAt: string }[], files: { modifiedAt: string }[] = []) =>
    backupsAtAGlance({ jobs, files } as Pick<BackupsOverview, 'files' | 'jobs'>)

  it('says when the newest file was made', () => {
    const files = [{ modifiedAt: '2026-12-01T00:00:00.000Z' }, { modifiedAt: '2026-12-03T00:00:00.000Z' }]
    expect(overview([], files)).toEqual({ state: 'idle', lastAt: '2026-12-03T00:00:00.000Z' })
  })

  it('reports a failure only while no later backup worked', () => {
    const failed = { status: 'failed', createdAt: '2026-12-02T00:00:00.000Z' }
    expect(overview([failed]).state).toBe('failed')
    expect(overview([failed, { status: 'completed', createdAt: '2026-12-03T00:00:00.000Z' }]).state).toBe('idle')
    expect(overview([failed, { status: 'running', createdAt: '2026-12-03T00:00:00.000Z' }]).state).toBe('running')
  })
})

it('picks the disk with the smallest share of free space', () => {
  const roomy = { freeBytes: 10, totalBytes: 20 }
  const full = { freeBytes: 50, totalBytes: 1000 }
  expect(fullest([roomy, full, { freeBytes: 0, totalBytes: 0 }])).toBe(full)
  expect(fullest([])).toBeUndefined()
})

describe('the main AI model', () => {
  const provider = (label: string, enabled: boolean, models: [string, string[], boolean?][], billingIssue?: object) =>
    ({
      label,
      enabled,
      billingIssue,
      models: models.map(([name, defaultFor, on = true]) => ({ label: name, defaultFor, enabled: on }))
    }) as unknown as AutomationAiProvider

  it('is the one that steers workflows, among those that are on', () => {
    const { models, main } = mainModel([
      provider('Off', false, [['Hidden', ['controller']]]),
      provider('Local', true, [
        ['Eyes', ['vision']],
        ['Brain', ['controller']],
        ['Paused', [], false]
      ])
    ])
    expect(models).toBe(2)
    expect(main).toMatchObject({ model: 'Brain', provider: 'Local' })
  })

  it('reports a billing problem only of a provider that is on', () => {
    expect(mainModel([provider('Off', false, [], {})]).billingIssue).toBe(false)
    expect(mainModel([provider('On', true, [], {})]).billingIssue).toBe(true)
  })
})

describe('agents at a glance', () => {
  it('counts an agent that is away or failed to answer, and keeps the last known list', () => {
    const connected = { host: host('connected') }
    const unreachable = { host: host('unreachable') }
    expect(inventoryAtAGlance([connected, unreachable, null])).toEqual({ lists: [connected, unreachable], away: 2 })
  })

  it('counts running machines and those that need something', () => {
    const list = {
      hosts: [host('connected'), host('unreachable'), host('disabled')],
      machines: [
        { state: 'running', restartNeeded: true },
        { state: 'running', restartNeeded: false },
        { state: 'crashed', restartNeeded: false },
        { state: 'shutoff', restartNeeded: false }
      ]
    } as VirtualMachineList
    expect(machinesAtAGlance(list)).toEqual({ total: 4, running: 2, attention: 2, away: 1 })
  })
})

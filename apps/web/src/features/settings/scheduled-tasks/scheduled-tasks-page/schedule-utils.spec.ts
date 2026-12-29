import { describe, expect, it } from 'vitest'
import { defaultForm, groupByCapability, normalizePayload, taskToForm } from './schedule-utils'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

describe('scheduled task payloads', () => {
  it('uses the default retention for each cleanup action until edited', () => {
    const history = defaultForm('clean_workflow_history')
    expect(normalizePayload(history)).toEqual({ retentionDays: 7 })
    expect(normalizePayload({ ...history, payload: { retentionDays: 3 } })).toEqual({ retentionDays: 3 })
    expect(normalizePayload(defaultForm('clean_image_build_history'))).toEqual({ retentionDays: 30 })
    expect(normalizePayload(defaultForm('clean_runtime_logs'))).toEqual({ retentionDays: 30 })
  })

  it('drops unrelated payload fields when changing the action', () => {
    const form = { ...defaultForm('clean_runtime_logs'), payload: { danglingOnly: false, retentionDays: 7 } }
    expect(normalizePayload(form)).toEqual({ retentionDays: 7 })
    expect(normalizePayload({ ...form, actionType: 'prune_images' })).toBeNull()
  })

  it('opens a virtual machine task with its machine payload and leaves it unchanged', () => {
    const task = {
      id: 'task-1',
      name: 'Start the build machine',
      enabled: true,
      kind: 'custom',
      predefinedKey: null,
      actionType: 'start_virtual_machine',
      payload: { hostId: 'local', uuid: 'a0000000-0000-4000-8000-000000000001' },
      cronExpression: '0 7 * * 1-5'
    } as unknown as ScheduledTask
    const form = taskToForm(task)

    expect(form.payload).toEqual(task.payload)
    expect(normalizePayload(form)).toEqual(task.payload)
    expect(normalizePayload({ ...form, payload: {} })).toBeNull()
    expect(normalizePayload({ ...form, actionType: 'prune_networks' })).toBeNull()
  })

  it('groups by feature in the order of the Features page and puts an unknown action last', () => {
    const items = [
      { id: 'gone', capability: undefined },
      { id: 'containers', capability: 'feature.container-workspaces' as const },
      { id: 'machines', capability: 'feature.virtual-machines' as const },
      { id: 'docker-2', capability: 'feature.docker' as const },
      { id: 'docker-1', capability: 'feature.docker' as const }
    ]
    expect(groupByCapability(items, item => item.capability).map(({ id }) => id)).toEqual([
      'docker-2',
      'docker-1',
      'machines',
      'containers',
      'gone'
    ])
  })
})

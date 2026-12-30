import {
  schedulePreviewSchema,
  scheduledTaskActionSchema,
  scheduledTaskSchema
} from '@rebroid/core/contracts/scheduled-tasks'
import { z } from 'zod'
import { startedBy } from '../jobs/client'
import { encodePathSegment } from '../path-segment'
import { request } from '../request'
import type { SaveScheduledTaskInput, ScheduledTaskActionType } from '@/shared/contracts/scheduled-task'

const actionGuard = (expected?: ScheduledTaskActionType) =>
  expected ? { 'x-expected-action-type': expected } : undefined

export const orchestratorScheduledTasksClient = {
  preview(cronExpression: string, signal?: AbortSignal) {
    return request(
      `/scheduled-tasks/preview?${new URLSearchParams({ cronExpression })}`,
      { signal },
      schedulePreviewSchema
    )
  },

  get(id: string) {
    return request(`/scheduled-tasks/${encodePathSegment(id)}`, undefined, scheduledTaskSchema)
  },

  listActions() {
    return request('/scheduled-tasks/actions', undefined, z.array(scheduledTaskActionSchema))
  },

  list() {
    return request('/scheduled-tasks', undefined, z.array(scheduledTaskSchema))
  },

  create(input: SaveScheduledTaskInput) {
    return request(
      '/scheduled-tasks',
      {
        method: 'POST',
        body: JSON.stringify(input)
      },
      scheduledTaskSchema
    )
  },

  update(id: string, input: Partial<SaveScheduledTaskInput>, expected?: ScheduledTaskActionType) {
    return request(
      `/scheduled-tasks/${encodePathSegment(id)}`,
      {
        method: 'PATCH',
        headers: actionGuard(expected),
        body: JSON.stringify(input)
      },
      scheduledTaskSchema
    )
  },

  runNow(id: string, userId?: string, expected?: ScheduledTaskActionType) {
    return request(
      `/scheduled-tasks/${encodePathSegment(id)}/run`,
      {
        method: 'POST',
        headers: { ...actionGuard(expected), ...startedBy(userId) }
      },
      scheduledTaskSchema
    )
  },

  remove(id: string, expected?: ScheduledTaskActionType) {
    return request(
      `/scheduled-tasks/${encodePathSegment(id)}`,
      {
        method: 'DELETE',
        headers: actionGuard(expected)
      },
      scheduledTaskSchema
    )
  }
}

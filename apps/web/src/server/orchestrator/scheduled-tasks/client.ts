import { z } from 'zod'
import { encodePathSegment } from '../path-segment'
import { request } from '../request'
import type {
  SaveScheduledTaskInput,
  SchedulePreview,
  ScheduledTask,
  ScheduledTaskAction,
  ScheduledTaskActionType
} from '@/shared/contracts/scheduled-task'

const actionGuard = (expected?: ScheduledTaskActionType) =>
  expected ? { 'x-expected-action-type': expected } : undefined

const schedulePreviewSchema = z.object({
  nextRunAt: z.iso.datetime(),
  timeZone: z.string().min(1)
})

export const orchestratorScheduledTasksClient = {
  preview(cronExpression: string, signal?: AbortSignal) {
    return request<SchedulePreview>(
      `/scheduled-tasks/preview?${new URLSearchParams({ cronExpression })}`,
      { signal },
      schedulePreviewSchema
    )
  },

  get(id: string) {
    return request<ScheduledTask>(`/scheduled-tasks/${encodePathSegment(id)}`)
  },

  listActions() {
    return request<ScheduledTaskAction[]>('/scheduled-tasks/actions')
  },

  list() {
    return request<ScheduledTask[]>('/scheduled-tasks')
  },

  create(input: SaveScheduledTaskInput) {
    return request<ScheduledTask>('/scheduled-tasks', {
      method: 'POST',
      body: JSON.stringify(input)
    })
  },

  update(id: string, input: Partial<SaveScheduledTaskInput>, expected?: ScheduledTaskActionType) {
    return request<ScheduledTask>(`/scheduled-tasks/${encodePathSegment(id)}`, {
      method: 'PATCH',
      headers: actionGuard(expected),
      body: JSON.stringify(input)
    })
  },

  runNow(id: string, expected?: ScheduledTaskActionType) {
    return request<ScheduledTask>(`/scheduled-tasks/${encodePathSegment(id)}/run`, {
      method: 'POST',
      headers: actionGuard(expected)
    })
  },

  remove(id: string, expected?: ScheduledTaskActionType) {
    return request<ScheduledTask>(`/scheduled-tasks/${encodePathSegment(id)}`, {
      method: 'DELETE',
      headers: actionGuard(expected)
    })
  }
}

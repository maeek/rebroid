import { encodePathSegment } from '../path-segment'
import { request } from '../request'
import type {
  SaveScheduledTaskInput,
  ScheduledTask,
  ScheduledTaskAction,
  ScheduledTaskActionType
} from '@/shared/contracts/scheduled-task'

const actionGuard = (expected?: ScheduledTaskActionType) =>
  expected ? { 'x-expected-action-type': expected } : undefined

export const orchestratorScheduledTasksClient = {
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

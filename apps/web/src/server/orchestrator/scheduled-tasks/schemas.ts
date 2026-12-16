import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type { SchedulePreview, ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'

// Owning modules register their own action types, so the BFF accepts any bounded string.
const actionTypeSchema = z.string().min(1).max(80)

export const schedulePreviewSchema = contractObject<SchedulePreview>()({
  nextRunAt: z.iso.datetime(),
  timeZone: z.string().min(1)
})

export const scheduledTaskSchema = contractObject<ScheduledTask>()({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  kind: z.enum(['predefined', 'custom']),
  predefinedKey: z.string().nullable(),
  cronExpression: z.string(),
  actionType: actionTypeSchema,
  payload: jsonObject.nullable(),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  lastStatus: z.enum(['never_run', 'success', 'failed']),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const scheduledTaskActionSchema = contractObject<ScheduledTaskAction>()({
  type: actionTypeSchema,
  label: z.string(),
  description: z.string()
})

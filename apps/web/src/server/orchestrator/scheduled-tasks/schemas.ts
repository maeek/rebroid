import { z } from 'zod'
import { contractObject, jsonObject } from '../response-schema'
import type { SchedulePreview, ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'

const actionTypeSchema = z.enum([
  'clean_orphaned_apk_files',
  'prune_images',
  'prune_containers',
  'prune_networks',
  'prune_volumes',
  'prune_all',
  'clean_runtime_logs',
  'clean_workflow_history',
  'clean_interrupted_image_builds',
  'clean_image_build_history',
  'measure_volume_sizes'
])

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

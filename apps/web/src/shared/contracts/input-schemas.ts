import { z } from 'zod'
import { cronExpressionLength, displayNameLength } from '@/shared/model/input-limits'

/** A device, workflow, schedule, maintenance task or image recipe name, untrimmed. */
export const displayNameSchema = z.string().min(displayNameLength.min).max(displayNameLength.max)

/** A cron expression as stored, untrimmed. */
export const cronExpressionSchema = z.string().min(cronExpressionLength.min).max(cronExpressionLength.max)

/** A cron expression typed by a person, with surrounding whitespace removed first. */
export const trimmedCronExpressionSchema = z.string().trim().min(cronExpressionLength.min).max(cronExpressionLength.max)

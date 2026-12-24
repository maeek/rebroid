import {
  createAndroidDeviceSchema,
  switchAndroidDeviceProfileSchema,
  updateAndroidDeviceNetworkPolicySchema,
  updateAndroidDeviceSchema
} from '@rebroid/core/contracts/android-devices'
import 'server-only'
import { z } from 'zod'
import { actionId } from '@/server/actions/validated-action'

/** The device an application action targets. */
export const applicationTarget = z.object({ id: actionId })

/**
 * Names a refused value after its top-level field, as the orchestrator does: a wrong entry of a list is
 * an error of the whole list, which is what the form shows.
 */
const byField = <Schema extends z.ZodType>(schema: Schema) =>
  z.unknown().transform((value, context): z.output<Schema> => {
    const parsed = schema.safeParse(value)
    if (parsed.success) return parsed.data
    for (const issue of parsed.error.issues) {
      context.issues.push({ ...issue, path: issue.path.slice(0, 1) } as z.core.$ZodRawIssue)
    }
    return z.NEVER
  })

export const networkPolicyInput = byField(updateAndroidDeviceNetworkPolicySchema)

export const updateApplicationInput = byField(updateAndroidDeviceSchema)

/** The action adds the owner itself. */
export const createApplicationInput = byField(createAndroidDeviceSchema.omit({ ownerUserId: true }))

export const switchProfileInput = switchAndroidDeviceProfileSchema.optional()

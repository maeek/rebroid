import { androidApplicationResourceLimits } from '@rebroid/core/android/redroid-runtime'
import 'server-only'
import { z } from 'zod'
import { actionId, actionInt } from '@/server/actions/validated-action'
import { displayNameSchema } from '@/shared/contracts/input-schemas'
import type {
  CreateApplicationActionInput,
  SwitchApplicationProfileInput,
  UpdateAndroidApplicationInput,
  UpdateNetworkPolicyInput
} from '@/shared/contracts/application'

/** The device an application action targets. */
export const applicationTarget = z.object({ id: actionId })

const applicationProfileMode = z.enum(['persistent', 'temporary'])
export const applicationProfileName = z.string().min(1).max(64)

const name = displayNameSchema
const containerImage = z.string().min(1).max(512)
const inactivityTimeoutSeconds = actionInt({ min: -1, max: 86_400 })
const memoryLimitMb = actionInt(androidApplicationResourceLimits.memoryLimitMb)
const cpuLimitCpus = z
  .number()
  .min(androidApplicationResourceLimits.cpuLimitCpus.min)
  .max(androidApplicationResourceLimits.cpuLimitCpus.max)
const containerArgs = z.string().max(2048)

/** An egress gateway's ID: an action ID made only of letters, digits, `_` and `-`. */
export const egressGatewayIdInput = actionId.regex(/^[A-Za-z0-9_-]+$/)

export const networkPolicyInput = z.strictObject({
  networkPolicyEnabled: z.boolean().optional(),
  networkPolicyAllowInternet: z.boolean().optional(),
  networkPolicyAllowCidrs: z.array(z.string().max(64)).max(1024).optional()
}) satisfies z.ZodType<UpdateNetworkPolicyInput>

export const updateApplicationInput = z.strictObject({
  name: name.optional(),
  containerImage: containerImage.optional(),
  inactivityTimeoutSeconds: inactivityTimeoutSeconds.optional(),
  memoryLimitMb: memoryLimitMb.nullable().optional(),
  cpuLimitCpus: cpuLimitCpus.nullable().optional(),
  containerArgs: containerArgs.nullable().optional()
}) satisfies z.ZodType<UpdateAndroidApplicationInput>

export const createApplicationInput = z.strictObject({
  name,
  containerImage: containerImage.optional(),
  inactivityTimeoutSeconds: inactivityTimeoutSeconds.optional(),
  memoryLimitMb: memoryLimitMb.optional(),
  cpuLimitCpus: cpuLimitCpus.optional(),
  containerArgs: containerArgs.optional(),
  uploadedApkId: actionId.optional(),
  ...networkPolicyInput.shape,
  egressGatewayId: egressGatewayIdInput.nullable().optional()
}) satisfies z.ZodType<CreateApplicationActionInput>

export const switchProfileInput = z
  .strictObject({
    profileMode: applicationProfileMode.optional(),
    profileName: applicationProfileName.optional()
  })
  .optional() satisfies z.ZodType<SwitchApplicationProfileInput | undefined>

/** A runtime file path inside /data; the orchestrator resolves and scopes it. */
export const runtimeFilePath = z
  .string()
  .max(4096)
  .refine(path => !path.includes('\0') && (path === '/data' || path.startsWith('/data/')))

/** A single runtime file or folder name. */
export const runtimeFileName = z
  .string()
  .min(1)
  .max(255)
  .refine(fileName => !/[/\0]/.test(fileName) && fileName !== '.' && fileName !== '..')

/** Options of a lifecycle action that a bulk change sends once per device. */
export const lifecycleActionOptions = z.strictObject({ refreshPages: z.boolean().optional() }).optional()

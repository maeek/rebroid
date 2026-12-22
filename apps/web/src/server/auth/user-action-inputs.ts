import 'server-only'
import { z } from 'zod'
import { locales } from '@/i18n/locales'
import { parseActionInput as parseValidatedActionInput } from '@/server/actions/validated-action'
import { bulkRequestLimit } from '@/shared/actions/bulk-action-results'
import { isAccentColor, type AccentColor } from '@/shared/model/theme/accent-color'
import { groupPermissionsSchema, groupQuotaSchema } from './user-model'

// Server Action arguments arrive from the browser. These schemas bound their shape and size; the account
// services still apply the semantic rules (password policy, known groups, avatar format).

export const accountIdSchema = z.string().min(1).max(200)
export const accountIdListSchema = z.array(accountIdSchema).min(1).max(bulkRequestLimit)

const passwordSchema = z.string().max(1024)
const accentColorSchema = z.custom<AccentColor>(value => typeof value === 'string' && isAccentColor(value))

export const userEditorInputSchema = z.object({
  username: z.string().max(120).optional(),
  name: z.string().max(200).optional(),
  password: passwordSchema.optional(),
  groupIds: z.array(accountIdSchema).max(256).optional(),
  disabled: z.boolean().optional(),
  // The services cap the decoded image at 2 MiB, which is about 2.8 MB once base64 encoded.
  avatarDataUrl: z.string().max(3_000_000).nullable().optional(),
  accentColor: accentColorSchema.optional(),
  locale: z.enum(locales).optional()
})

export const createUserInputSchema = userEditorInputSchema.extend({
  username: z.string().max(120),
  password: passwordSchema
})

const groupFieldsSchema = z.object({
  name: z.string().max(200),
  description: z.string().max(2000),
  permissions: groupPermissionsSchema,
  quotas: groupQuotaSchema
})

export const createGroupInputSchema = groupFieldsSchema
export const updateGroupInputSchema = groupFieldsSchema.partial()

export const passwordChangeInputSchema = z.object({
  currentPassword: passwordSchema,
  newPassword: passwordSchema
})

export const mfaCodeSchema = z.string().max(64)

/** Account actions report invalid input as 422 without field errors. */
export const parseActionInput = <Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  message = 'Check the submitted values and try again.'
): z.output<Schema> => parseValidatedActionInput(schema, input, { message, status: 422, reportFields: false })

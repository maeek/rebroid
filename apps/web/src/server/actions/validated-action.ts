import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'

/** The message an action returns when its input does not match the schema, unless it supplies its own. */
export const invalidActionInputMessage = 'Check the request and try again.'

const rootField = 'input'
const maxReportedFields = 20
const maxFieldNameLength = 120

const issueMessages: Partial<Record<z.core.$ZodIssue['code'], string>> = {
  invalid_type: 'Enter a value of the expected type.',
  too_small: 'Enter a larger or longer value.',
  too_big: 'Enter a smaller or shorter value.',
  invalid_value: 'Choose an allowed value.',
  invalid_format: 'Enter a value in the expected format.',
  not_multiple_of: 'Enter a value in the allowed steps.',
  unrecognized_keys: 'Remove this unsupported field.'
}
const fallbackIssueMessage = 'Enter a valid value.'

const fieldName = (path: readonly PropertyKey[]) =>
  (path.length ? path.map(segment => String(segment)).join('.') : rootField).slice(0, maxFieldNameLength)

const issueFields = (issue: z.core.$ZodIssue) =>
  issue.code === 'unrecognized_keys' ? issue.keys.map(key => fieldName([...issue.path, key])) : [fieldName(issue.path)]

/**
 * Field errors for a failed parse. Only field paths reach the caller: each message is either the
 * action's own message for that field or a generic one chosen by issue code, never Zod's text.
 */
const actionInputFieldErrors = (
  error: z.ZodError,
  fieldMessages: Readonly<Record<string, string>> = {}
): Record<string, string[]> => {
  const fieldErrors: Record<string, string[]> = {}
  for (const issue of error.issues) {
    for (const field of issueFields(issue)) {
      if (Object.hasOwn(fieldErrors, field)) continue
      if (Object.keys(fieldErrors).length >= maxReportedFields) return fieldErrors
      const message = Object.hasOwn(fieldMessages, field) ? fieldMessages[field] : undefined
      fieldErrors[field] = [message ?? issueMessages[issue.code] ?? fallbackIssueMessage]
    }
  }
  return fieldErrors
}

export interface ActionInputOptions {
  /** The summary message of the validation failure. */
  message?: string
  /** Messages for specific fields, keyed by dotted path such as `name` or `triggerConfig.cronExpression`. */
  fieldMessages?: Readonly<Record<string, string>>
  /** The HTTP status of the validation failure. Defaults to 400. */
  status?: number
  /** Whether the failure lists field errors. Defaults to true. */
  reportFields?: boolean
}

/**
 * Parses a server action's untrusted arguments. Invalid input throws a `validation` PublicActionError,
 * which `runSafeAction` turns into the action's usual failure result with field errors.
 */
export function parseActionInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
  { message = invalidActionInputMessage, fieldMessages, status = 400, reportFields = true }: ActionInputOptions = {}
): z.output<Schema> {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  throw new PublicActionError(message, {
    code: 'validation',
    status,
    ...(reportFields ? { fieldErrors: actionInputFieldErrors(parsed.error, fieldMessages) } : {})
  })
}

/** An opaque resource identifier: non-empty, bounded and free of whitespace and control characters. */
export const actionId = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[^\s\p{Cc}]+$/u)

/** A whole number within inclusive bounds. */
export const actionInt = ({ min, max }: { readonly min: number; readonly max: number }) => z.int().min(min).max(max)

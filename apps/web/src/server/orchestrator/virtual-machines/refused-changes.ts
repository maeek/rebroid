import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'

type Refused = NonNullable<NonNullable<OrchestratorRequestError['details']>['definitionErrors']>

/** Codes by the field they are about, or under `fallback` for the change as a whole. */
export const byField = (fallback: string) => (refused: Refused) => {
  const fieldErrors: Record<string, string[]> = {}
  for (const { field, code } of refused) (fieldErrors[field ?? fallback] ??= []).push(code)
  return fieldErrors
}

/** Turns the refused parts of a change into a 422 whose `fieldErrors` the form shows. Any other error stays as it is. */
export const refusedAsFieldErrors = async <T>(
  request: () => Promise<T>,
  message: string,
  group: (refused: Refused) => Record<string, string[]>
) => {
  try {
    return await request()
  } catch (error) {
    const refused = error instanceof OrchestratorRequestError ? error.details?.definitionErrors : undefined
    if (!refused) throw error
    throw new PublicActionError(message, { code: 'validation', status: 422, fieldErrors: group(refused) })
  }
}

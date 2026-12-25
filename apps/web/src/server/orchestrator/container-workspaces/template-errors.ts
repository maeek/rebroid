import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'

/** Lets an administrator read what a template asks for in vain. For others that is a setting they may not see. */
export const startError = (error: unknown, administrator: boolean) => {
  if (!administrator || !(error instanceof OrchestratorRequestError)) return error
  const message = error.message.trim()
  if (error.details?.code !== 'workspace_template_unfit' || !message) return error
  return new PublicActionError(message, { code: 'conflict', status: error.status })
}

/** Passes on which fields the orchestrator refused, so that the form can show the message beside them. */
export const templateSaveError = (error: unknown) => {
  if (!(error instanceof OrchestratorRequestError) || error.details?.transport) return error
  const { code, fields } = error.details ?? {}
  const message = error.message.trim()
  if (!message || !fields?.length || (code !== 'validation' && code !== 'conflict')) return error
  return new PublicActionError(message, {
    code,
    status: code === 'conflict' ? 409 : 422,
    fieldErrors: Object.fromEntries(fields.map(field => [field, [message]]))
  })
}

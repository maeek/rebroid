import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { OrchestratorRequestError } from '../request'

export const throwOpenAppQuotaError = (error: unknown): never => {
  if (error instanceof OrchestratorRequestError && error.details?.code === 'open_app_quota_exceeded') {
    throw new PublicActionError('Open app limit reached. Stop an app before starting another.', {
      messageKey: 'errors.limits.openApps',
      code: 'conflict',
      status: 409
    })
  }
  throw error
}

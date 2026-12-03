import { PublicActionError } from '@/server/errors/public-action-error'
import { isApplicationId } from '@/shared/model/application-id'

export const applicationPath = (id: string) => {
  if (!isApplicationId(id)) {
    throw new PublicActionError('Application not found.', { code: 'not_found', status: 404 })
  }
  return `/devices/${encodeURIComponent(id)}`
}

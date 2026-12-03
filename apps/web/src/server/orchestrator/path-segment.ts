import { PublicActionError } from '@/server/errors/public-action-error'

export const encodePathSegment = (value: string) => {
  // The URL parser normalizes dot segments even if their dots are percent-encoded.
  if (typeof value !== 'string' || !value || value === '.' || value === '..') {
    throw new PublicActionError('Invalid resource identifier.', { code: 'validation', status: 400 })
  }
  return encodeURIComponent(value)
}

import { liveEventsTokenSchema } from '@rebroid/core/contracts/live-events'
import 'server-only'
import { jsonRequest } from '../request'
import type { LiveEventsGrant } from '@/shared/contracts/live-events'

export const orchestratorLiveEventsClient = {
  createToken(grant: LiveEventsGrant, signal?: AbortSignal) {
    return jsonRequest('/events/token', 'POST', grant, liveEventsTokenSchema, { signal })
  }
}

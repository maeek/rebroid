import 'server-only'
import { z } from 'zod'
import { jsonRequest } from '../request'
import { contractObject } from '../response-schema'
import type { LiveEventsGrant, LiveEventsToken } from '@/shared/contracts/live-events'

const tokenSchema = contractObject<LiveEventsToken>()({ token: z.string(), expiresAt: z.string() })

export const orchestratorLiveEventsClient = {
  createToken(grant: LiveEventsGrant, signal?: AbortSignal) {
    return jsonRequest('/events/token', 'POST', grant, tokenSchema, { signal })
  }
}

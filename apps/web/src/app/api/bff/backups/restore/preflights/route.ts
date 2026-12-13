import { restoreRouteHandlers } from '@/server/backups/restore-route-handlers'

export const POST = restoreRouteHandlers('console').startPreflight

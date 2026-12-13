import { restoreRouteHandlers } from '@/server/backups/restore-route-handlers'

export const GET = restoreRouteHandlers('setup').getPreflight

import { logLevelSettingsSchema } from '@rebroid/core/contracts/logging'
import 'server-only'
import { logger, setLogLevel } from '@/server/observability/logger'
import { request } from '@/server/orchestrator/request'
import { webLogLevel } from '@/shared/contracts/log-level'

const syncIntervalMs = 30_000
const syncState = globalThis as typeof globalThis & { rebroidLogLevelSync?: NodeJS.Timeout }

/**
 * Follows the level saved in the server settings. The orchestrator owns it; this process applies
 * a change saved through itself at once and one saved elsewhere, or before a restart, within 30 seconds.
 */
export const startLogLevelSync = () => {
  if (syncState.rebroidLogLevelSync) return
  const sync = async () => {
    try {
      setLogLevel(webLogLevel(await request('/platform/logging', { timeoutMs: 5_000 }, logLevelSettingsSchema)))
    } catch (error) {
      // eslint-disable-next-line testing-library/no-debugging-utils -- the logger's debug level, not Testing Library
      logger.debug('log_level.sync_failed', { errorName: error instanceof Error ? error.name : 'UnknownError' })
    }
  }
  void sync()
  syncState.rebroidLogLevelSync = setInterval(() => void sync(), syncIntervalMs)
  syncState.rebroidLogLevelSync.unref()
}

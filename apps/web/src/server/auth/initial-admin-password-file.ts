import { rm } from 'node:fs/promises'
import 'server-only'
import { logger } from '@/server/observability/logger'
import { bootstrapAdminId } from './user-model'

/**
 * The container entrypoint generates the first administrator's password into a file and passes its path here.
 * Once that administrator sets their own password, the file only exposes an old credential, so it is deleted.
 * An operator-supplied INITIAL_ADMIN_PASSWORD has no file.
 */
export const discardInitialAdminPasswordFile = async (userId: string) => {
  const path = process.env.INITIAL_ADMIN_PASSWORD_FILE?.trim()
  if (userId !== bootstrapAdminId || !path) return
  try {
    await rm(path, { force: true })
    logger.info('auth.initial_admin_password_file_deleted')
  } catch (error) {
    logger.warn('auth.initial_admin_password_file_delete_failed', {
      reason: error instanceof Error && 'code' in error ? String(error.code) : 'unknown'
    })
  }
}

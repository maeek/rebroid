import { backupSetupPath, isFirstSetupPath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'

/**
 * Decides whether a protected page sends the initial administrator to the first of the setup steps, or sends anyone
 * else away from them. The administrator moves between the steps freely, because only the last one saves. It runs after
 * the required password change and MFA setup, which own the redirect while they apply.
 */
export const usageSetupRedirectPath = ({
  passwordChangeRequired,
  mfaSetupRequired,
  setupAdministrator,
  usageSetupPending,
  pathname
}: {
  passwordChangeRequired: boolean
  mfaSetupRequired: boolean
  setupAdministrator: boolean
  usageSetupPending: boolean
  pathname: string
}) => {
  if (passwordChangeRequired || mfaSetupRequired) return null
  const shown = setupAdministrator && usageSetupPending
  if (shown === isFirstSetupPath(pathname)) return null
  return shown ? backupSetupPath : pagePath('/machines')
}

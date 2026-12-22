import { usageSetupPath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'

/**
 * Decides whether a protected page sends the initial administrator to the usage setup, or sends anyone else away
 * from it. It runs after the required password change and MFA setup, which own the redirect while they apply.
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
  if (shown && pathname !== usageSetupPath) return usageSetupPath
  if (!shown && pathname === usageSetupPath) return pagePath('/machines')
  return null
}

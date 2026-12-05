import { authPageHref, requiredPasswordChangePath, safeReturnPath } from '@/shared/model/auth-return-path'

export const passwordChangeRedirectPath = ({
  passwordChangeRequired,
  pathname,
  returnTo
}: {
  passwordChangeRequired: boolean
  pathname: string
  returnTo?: string | null
}) => {
  if (passwordChangeRequired && pathname !== requiredPasswordChangePath) {
    return authPageHref(requiredPasswordChangePath, returnTo)
  }

  if (!passwordChangeRequired && pathname === requiredPasswordChangePath) {
    return safeReturnPath(returnTo) ?? '/'
  }

  return null
}

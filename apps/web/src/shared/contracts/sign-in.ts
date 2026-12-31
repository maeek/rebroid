export interface PasswordSignIn {
  username: string
  password: string
  /** From the authenticator, or a recovery code. */
  code?: string
}

/** The password was right: either the browser is signed in, or the account also asks for a code. */
export type SignInResult = { codeRequired: true } | { codeRequired: false; passwordChangeRequired: boolean }

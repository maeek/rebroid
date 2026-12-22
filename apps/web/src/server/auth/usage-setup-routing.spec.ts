import { describe, expect, it } from 'vitest'
import { usageSetupPath } from '@/shared/model/auth-return-path'
import { pagePath } from '@/shared/navigation/path'
import { usageSetupRedirectPath } from './usage-setup-routing'

const initialAdministrator = {
  passwordChangeRequired: false,
  mfaSetupRequired: false,
  setupAdministrator: true,
  usageSetupPending: true,
  pathname: '/machines'
}

describe('usage setup route enforcement', () => {
  it('sends the initial administrator to the usage setup while it is pending', () => {
    expect(usageSetupRedirectPath(initialAdministrator)).toBe(usageSetupPath)
  })

  it('lets the initial administrator stay on the usage setup', () => {
    expect(usageSetupRedirectPath({ ...initialAdministrator, pathname: usageSetupPath })).toBeNull()
  })

  it('leaves the required password change in charge until it is done', () => {
    expect(usageSetupRedirectPath({ ...initialAdministrator, passwordChangeRequired: true })).toBeNull()
  })

  it('leaves MFA setup in charge until it is done', () => {
    expect(usageSetupRedirectPath({ ...initialAdministrator, mfaSetupRequired: true })).toBeNull()
  })

  it('never shows the usage setup once it is done', () => {
    expect(usageSetupRedirectPath({ ...initialAdministrator, usageSetupPending: false })).toBeNull()
    expect(
      usageSetupRedirectPath({ ...initialAdministrator, usageSetupPending: false, pathname: usageSetupPath })
    ).toBe(pagePath('/machines'))
  })

  it('never shows the usage setup to anyone but the initial administrator', () => {
    const otherUser = { ...initialAdministrator, setupAdministrator: false }
    expect(usageSetupRedirectPath(otherUser)).toBeNull()
    expect(usageSetupRedirectPath({ ...otherUser, pathname: usageSetupPath })).toBe(pagePath('/machines'))
  })
})

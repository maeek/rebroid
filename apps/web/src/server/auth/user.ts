import 'server-only'
import { userAccountService } from './user-account-service'
import { userGroupService } from './user-group-service'
import { userMfaService } from './user-mfa-service'
import { userPasswordService } from './user-password-service'
import { authenticate, getUserById, listGroups, verifyPrimaryCredentials, verifyUserPassword } from './user-queries'

export const userService = {
  authenticate,
  getUserById,
  listGroups,
  verifyPrimaryCredentials,
  verifyUserPassword,
  ...userAccountService,
  ...userGroupService,
  ...userMfaService,
  ...userPasswordService
}

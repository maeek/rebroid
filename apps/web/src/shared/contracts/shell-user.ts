import type { LocaleSource } from '@/i18n/locales'
import type { PublicUser } from '@/shared/contracts/auth-user'

export type ShellUser = Pick<PublicUser, 'avatarDataUrl' | 'name' | 'isPlatformAdmin'> & {
  /** Whether the user has picked a language; the account menu uses it to settle the browser suggestion. */
  localeSource?: LocaleSource
  canCreateApp?: boolean
  canUseExternalDevices?: boolean
  canEnrollExternalDevices?: boolean
  canCreateVirtualMachines?: boolean
  canManageWorkflows?: boolean
  canInspectRuns?: boolean
  canBrowseApks?: boolean
  canReviewApks?: boolean
  canViewVirtualMachines?: boolean
}

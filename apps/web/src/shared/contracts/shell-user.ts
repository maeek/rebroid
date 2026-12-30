import type { LocaleSource } from '@/i18n/locales'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { PermissionMap } from '@/shared/permissions/permissions'

export type ShellUser = Pick<PublicUser, 'avatarDataUrl' | 'name' | 'isPlatformAdmin'> & {
  id?: string
  /** What the account may do, to draw a page before the server has answered. The server checks every right itself. */
  permissions?: PermissionMap
  /** Whether the user has picked a language; the account menu uses it to settle the browser suggestion. */
  localeSource?: LocaleSource
  /** The kinds of machine the account has permission to add, whether or not their features are on. */
  permittedKinds?: readonly MachineKindId[]
  canUseExternalDevices?: boolean
  canManageWorkflows?: boolean
  canInspectRuns?: boolean
  canConnectAssistants?: boolean
  canBrowseApks?: boolean
  canReviewApks?: boolean
  canViewVirtualMachines?: boolean
}

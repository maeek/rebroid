import 'server-only'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { canInspectWorkflowRuns } from '@/shared/permissions/workflows'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { ShellUser } from '@/shared/contracts/shell-user'

export const toShellUser = (user: PublicUser): ShellUser => ({
  name: user.name,
  avatarDataUrl: user.avatarDataUrl,
  isPlatformAdmin: user.isPlatformAdmin,
  localeSource: user.localeSource,
  canCreateApp: hasPermission(user.effectivePermissions, 'applications:create'),
  canManageWorkflows: hasPermission(user.effectivePermissions, 'automations:manage'),
  canUseExternalDevices: hasPermission(user.effectivePermissions, 'devices:use-external'),
  canEnrollExternalDevices: hasPermission(user.effectivePermissions, 'devices:enroll-external'),
  canInspectRuns: canInspectWorkflowRuns(user.effectivePermissions),
  canBrowseApks: canBrowseApks(user.effectivePermissions),
  canReviewApks: hasPermission(user.effectivePermissions, 'apks:review'),
  canViewVirtualMachines: virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin).view,
  canCreateVirtualMachines: virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin).create
})

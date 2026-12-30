import 'server-only'
import { addableKinds } from '@/shared/model/machines/machine-kinds'
import { canBrowseApks } from '@/shared/permissions/applications'
import { hasPermission } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { canInspectWorkflowRuns, mayConnectAssistants } from '@/shared/permissions/workflows'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { ShellUser } from '@/shared/contracts/shell-user'

export const toShellUser = (user: PublicUser): ShellUser => ({
  id: user.id,
  name: user.name,
  avatarDataUrl: user.avatarDataUrl,
  isPlatformAdmin: user.isPlatformAdmin,
  localeSource: user.localeSource,
  permissions: user.effectivePermissions,
  permittedKinds: addableKinds(
    { permissions: user.effectivePermissions, isPlatformAdmin: user.isPlatformAdmin },
    () => true
  ),
  canManageWorkflows: hasPermission(user.effectivePermissions, 'automations:manage'),
  canUseExternalDevices: hasPermission(user.effectivePermissions, 'devices:use-external'),
  canInspectRuns: canInspectWorkflowRuns(user.effectivePermissions),
  canConnectAssistants: mayConnectAssistants(user.effectivePermissions),
  canBrowseApks: canBrowseApks(user.effectivePermissions),
  canReviewApks: hasPermission(user.effectivePermissions, 'apks:review'),
  canViewVirtualMachines: virtualMachineAbilities(user.effectivePermissions, user.isPlatformAdmin).view
})

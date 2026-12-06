import 'server-only'
import { canInspectActiveWorkflowRuns } from '@/server/orchestrator/automations/active-workflow-runs-query'
import { hasPermission } from '@/shared/permissions/permissions'
import type { ShellUser } from '@/features/shell/components/shell-user'
import type { PublicUser } from '@/shared/contracts/auth-user'

export const toShellUser = (user: PublicUser): ShellUser => ({
  name: user.name,
  avatarDataUrl: user.avatarDataUrl,
  isPlatformAdmin: user.isPlatformAdmin,
  canCreateApp: hasPermission(user.effectivePermissions, 'applications:create'),
  canManageWorkflows: hasPermission(user.effectivePermissions, 'automations:manage'),
  canUseExternalDevices: hasPermission(user.effectivePermissions, 'devices:use-external'),
  canEnrollExternalDevices: hasPermission(user.effectivePermissions, 'devices:enroll-external'),
  canInspectRuns: canInspectActiveWorkflowRuns(user.effectivePermissions),
  canBrowseApks:
    hasPermission(user.effectivePermissions, 'applications:create') ||
    hasPermission(user.effectivePermissions, 'applications:update-apk'),
  canReviewApks: hasPermission(user.effectivePermissions, 'apks:review')
})

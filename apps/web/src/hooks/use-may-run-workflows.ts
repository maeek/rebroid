'use client'

import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useShellUser } from '@/shared/model/shell-user-context'
import { hasPermission } from '@/shared/permissions/permissions'

/** Whether a machine's page will have its Workflows tab, for the tabs of a page that still loads. */
export const useMayRunWorkflows = () => {
  const permissions = useShellUser()?.permissions ?? {}
  const { isFeatureEnabled } = useFeatureFlags()
  return hasPermission(permissions, 'automations:run') && isFeatureEnabled('feature.workflows')
}

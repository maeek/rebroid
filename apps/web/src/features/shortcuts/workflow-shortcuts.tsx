import { runSafeAction } from '@/server/actions/safe-action'
import { personalShortcutUser } from '@/server/shortcuts/access'
import { readDeviceShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { hasPermission } from '@/shared/permissions/permissions'
import { ShortcutList } from './shortcut-list'
import { ShortcutSidebar } from './shortcut-sidebar'
import type { ShortcutScope } from '@/shared/contracts/workflow-shortcut'

export async function PersonalShortcuts({ scope }: { scope: ShortcutScope }) {
  const user = await personalShortcutUser()
  if (scope === 'external' && !user.canBrowseExternal) return null

  const initial = await runSafeAction(() => readShortcuts(scope, scope === 'all' ? 5 : 3), {
    fallbackMessage: 'Could not load your shortcuts.'
  })
  if (!initial.ok && ['unauthenticated', 'forbidden', 'not_found'].includes(initial.error.code)) return null
  if (initial.ok && !initial.data.length) {
    const options = await runSafeAction(() => readDeviceShortcutOptions(scope), {
      fallbackMessage: 'Could not load shortcut options.'
    })
    if (options.ok && !options.data.length) return null
  }
  return (
    <ShortcutList
      key={user.ownerUserId + scope}
      scope={scope}
      ownerId={user.ownerUserId}
      initial={initial}
      canRunWorkflows={user.canRunWorkflows}
      canStart={hasPermission(user.permissions, 'applications:start')}
      canPinProfile={hasPermission(user.permissions, 'applications:switch-profile')}
    />
  )
}

export async function ConsoleWorkflowShortcuts({ initialCollapsed }: { initialCollapsed: boolean }) {
  const content = await PersonalShortcuts({ scope: 'all' })
  return <ShortcutSidebar initialCollapsed={initialCollapsed}>{content}</ShortcutSidebar>
}

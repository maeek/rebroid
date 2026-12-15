import { runSafeAction } from '@/server/actions/safe-action'
import { personalShortcutUser } from '@/server/shortcuts/access'
import { readDeviceShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { resolveRunLaunchAccess } from '@/shared/permissions/workflows'
import { ShortcutList } from './shortcut-list'
import { ShortcutSidebar } from './shortcut-sidebar'

export async function PersonalShortcuts() {
  const user = await personalShortcutUser()
  const initial = await runSafeAction(() => readShortcuts('all', 5), {
    fallbackMessage: 'Could not load your shortcuts.'
  })
  if (!initial.ok && ['unauthenticated', 'forbidden', 'not_found'].includes(initial.error.code)) return null
  if (initial.ok && !initial.data.length) {
    const options = await runSafeAction(() => readDeviceShortcutOptions('all'), {
      fallbackMessage: 'Could not load shortcut options.'
    })
    if (options.ok && !options.data.length) return null
  }
  const launch = resolveRunLaunchAccess(user.permissions)
  return (
    <ShortcutList
      key={user.ownerUserId}
      scope='all'
      ownerId={user.ownerUserId}
      initial={initial}
      canRunWorkflows={user.canRunWorkflows}
      canStart={launch.canStart}
      canPinProfile={launch.canSwitchProfile}
    />
  )
}

export async function ConsoleWorkflowShortcuts({ initialCollapsed }: { initialCollapsed: boolean }) {
  const content = await PersonalShortcuts()
  return <ShortcutSidebar initialCollapsed={initialCollapsed}>{content}</ShortcutSidebar>
}

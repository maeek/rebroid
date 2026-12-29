import { runSafeAction } from '@/server/actions/safe-action'
import { personalShortcutUser } from '@/server/shortcuts/access'
import { readMachineShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { canOpenVmConsole } from '@/shared/permissions/vm-console'
import { resolveRunLaunchAccess } from '@/shared/permissions/workflows'
import { ShortcutList } from './shortcut-list'
import { ShortcutSidebar } from './shortcut-sidebar'

export async function PersonalShortcuts() {
  const user = await personalShortcutUser()
  const initial = await runSafeAction(() => readShortcuts('all', 5), {
    fallbackMessage: 'Could not load your shortcuts.'
  })
  if (!initial.ok && ['unauthenticated', 'forbidden', 'not_found'].includes(initial.error.code)) return null
  const { shortcutKinds } = user
  const runsOnOtherMachines =
    user.canRunWorkflows &&
    (shortcutKinds['virtual-machine'] || shortcutKinds['container-workspace'] || shortcutKinds.container)
  let hasMachines = true
  if (initial.ok && !initial.data.length) {
    const options = await runSafeAction(() => readMachineShortcutOptions('all'), {
      fallbackMessage: 'Could not load shortcut options.'
    })
    hasMachines = !options.ok || options.data.machines.length > 0 || options.data.unread.length > 0
    if (!hasMachines && !runsOnOtherMachines) return null
  }
  const launch = resolveRunLaunchAccess(user.permissions)
  return (
    <ShortcutList
      key={user.ownerUserId}
      scope='all'
      ownerId={user.ownerUserId}
      initial={initial}
      hasMachines={hasMachines}
      canRunWorkflows={user.canRunWorkflows}
      canStart={launch.canStart}
      canPinProfile={launch.canSwitchProfile}
      openable={{
        console: canOpenVmConsole(user.permissions),
        container: containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin).open
      }}
    />
  )
}

export async function ConsoleWorkflowShortcuts({ initialCollapsed }: { initialCollapsed: boolean }) {
  const content = await PersonalShortcuts()
  return <ShortcutSidebar initialCollapsed={initialCollapsed}>{content}</ShortcutSidebar>
}

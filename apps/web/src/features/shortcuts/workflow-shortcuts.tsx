import { runSafeAction } from '@/server/actions/safe-action'
import { personalShortcutUser } from '@/server/shortcuts/access'
import { readDeviceShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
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
  const reachesOtherMachines = user.canRunWorkflows && (shortcutKinds['virtual-machine'] || shortcutKinds.container)
  let hasDevices = true
  if (initial.ok && !initial.data.length) {
    const options = await runSafeAction(() => readDeviceShortcutOptions('all'), {
      fallbackMessage: 'Could not load shortcut options.'
    })
    hasDevices = !options.ok || options.data.length > 0
    if (!hasDevices && !reachesOtherMachines) return null
  }
  const launch = resolveRunLaunchAccess(user.permissions)
  return (
    <ShortcutList
      key={user.ownerUserId}
      scope='all'
      ownerId={user.ownerUserId}
      initial={initial}
      hasDevices={hasDevices}
      canRunWorkflows={user.canRunWorkflows}
      canStart={launch.canStart}
      canPinProfile={launch.canSwitchProfile}
      canOpenConsole={canOpenVmConsole(user.permissions)}
    />
  )
}

export async function ConsoleWorkflowShortcuts({ initialCollapsed }: { initialCollapsed: boolean }) {
  const content = await PersonalShortcuts()
  return <ShortcutSidebar initialCollapsed={initialCollapsed}>{content}</ShortcutSidebar>
}

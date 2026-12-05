import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readShortcutOptions, readShortcuts } from '@/server/shortcuts/queries'
import { hasPermission } from '@/shared/permissions/permissions'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ShortcutList } from './shortcut-list'
import { ShortcutSidebar } from './shortcut-sidebar'
import type { ShortcutScope } from '@/shared/contracts/workflow-shortcut'

export async function PersonalShortcuts({ scope }: { scope: ShortcutScope }) {
  const [user, manifest] = await Promise.all([getCurrentUserContext('api'), loadFeatureFlags()])
  if (
    scope === 'external' &&
    (!hasPermission(user.permissions, 'devices:use-external') ||
      (manifest && !manifest.features.some(flag => flag.key === 'feature.external-devices' && flag.effective)))
  )
    return null
  if (
    !hasPermission(user.permissions, 'automations:run') ||
    (manifest && !manifest.features.some(flag => flag.key === 'feature.workflows' && flag.effective))
  )
    return null

  const initial = await runSafeAction(() => readShortcuts(scope, scope === 'all' ? 5 : 3), {
    fallbackMessage: 'Could not load your shortcuts.'
  })
  if (!initial.ok && ['unauthenticated', 'forbidden', 'not_found'].includes(initial.error.code)) return null
  if (initial.ok && !initial.data.length) {
    const options = await runSafeAction(() => readShortcutOptions(scope), {
      fallbackMessage: 'Could not load shortcut options.'
    })
    if (!options.ok || !options.data.targets.length) return null
    if (!options.data.workflows.length) {
      return (
        <p className='text-sm text-foreground-muted'>
          Shortcuts need a saved workflow.{' '}
          {hasPermission(user.permissions, 'automations:manage') ? (
            <ResourceLink
              href='/automations/create'
              className='inline-flex min-h-11 items-center'
            >
              Create workflow
            </ResourceLink>
          ) : (
            'Ask an administrator for permission to create workflows.'
          )}
        </p>
      )
    }
  }
  return (
    <ShortcutList
      key={user.ownerUserId + scope}
      scope={scope}
      ownerId={user.ownerUserId}
      initial={initial}
      canStart={hasPermission(user.permissions, 'applications:start')}
      canPinProfile={hasPermission(user.permissions, 'applications:switch-profile')}
    />
  )
}

export async function ConsoleWorkflowShortcuts({ initialCollapsed }: { initialCollapsed: boolean }) {
  const content = await PersonalShortcuts({ scope: 'all' })
  return content ? <ShortcutSidebar initialCollapsed={initialCollapsed}>{content}</ShortcutSidebar> : null
}

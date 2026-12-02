import { Suspense } from 'react'
import { Section } from '@/components/ui/section'
import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { readShortcuts } from '@/server/shortcuts/queries'
import { hasPermission } from '@/shared/permissions/permissions'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ShortcutList } from './shortcut-list'
import type { ShortcutScope } from '@/shared/contracts/workflow-shortcut'

async function PersonalShortcuts({ scope }: { scope: ShortcutScope }) {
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
  ) {
    if (scope !== 'all' || user.isPlatformAdmin) return null
    return (
      <Section
        surface='plain'
        title='My shortcuts'
      >
        <p className='text-sm text-foreground-muted'>Workflow shortcuts are unavailable for this account.</p>
        <ResourceLink
          href='/apps'
          className='inline-flex min-h-11 items-center self-start'
        >
          Open Apps
        </ResourceLink>
      </Section>
    )
  }
  return (
    <ShortcutList
      key={user.ownerUserId + scope}
      scope={scope}
      ownerId={user.ownerUserId}
      initial={await runSafeAction(() => readShortcuts(scope, scope === 'all' ? 5 : 3), {
        fallbackMessage: 'Could not load your shortcuts.'
      })}
      canStart={hasPermission(user.permissions, 'applications:start')}
      canPinProfile={hasPermission(user.permissions, 'applications:switch-profile')}
    />
  )
}

export function WorkflowShortcuts({ scope }: { scope: ShortcutScope }) {
  return (
    <Suspense fallback={null}>
      <PersonalShortcuts scope={scope} />
    </Suspense>
  )
}

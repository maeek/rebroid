import { useRouter } from 'next/navigation'
import { useRecentMachineActions } from '@/shared/machine-actions/recent/use-recent-machine-actions'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { RecentAppLink } from './recent-app-link'
import type { NavigationVariant } from './protected-navigation-config'
import type { ShellNavigationHandler } from './shell-navigation-handler'
import type { RecentApp } from '@/shared/contracts/recent-app'

/** The recent machines as entries of the navigation's list, with one set of menus and dialogs for all of them. */
export const RecentMachineLinks = ({
  machines,
  variant,
  onNavigate,
  onClose
}: {
  machines: readonly { app: RecentApp; isActive: boolean }[]
  variant: NavigationVariant
  onNavigate?: ShellNavigationHandler
  onClose?: () => void
}) => {
  const router = useRouter()
  const actions = useRecentMachineActions({
    onDeviceStart: app => {
      const href = app.href ?? appResourceHref(app.id)
      if (onNavigate) onNavigate(href, app.name)
      else router.push(href)
    },
    onCloned: onClose
  })
  return (
    <>
      {machines.map(({ app, isActive }) => (
        <RecentAppLink
          key={app.href ?? app.id}
          app={app}
          variant={variant}
          isActive={isActive}
          actions={actions}
          onNavigate={onNavigate}
        />
      ))}
      {actions.dialogs}
    </>
  )
}

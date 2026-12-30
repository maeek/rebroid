'use client'

import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStartAtTop } from '@/hooks/use-start-at-top'
import { useRemoteDesktopActions } from '@/shared/machine-actions/remote-desktop/use-remote-desktop-actions'
import { useKnownRemoteDesktop } from '@/shared/model/machines/known-machines'
import { remoteDesktopHref, remoteDesktopPage, remoteDesktopViews } from '@/shared/model/machines/remote-desktop'
import { useShellUser } from '@/shared/model/shell-user-context'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { LoadingPageRefresh } from '@/shared/ui/actions/loading-page-refresh'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineActionsWait } from '@/shared/ui/machine-actions/machine-actions-wait'
import { RemoteDesktopDetails } from './remote-desktop-details'
import { RemoteDesktopSectionSkeleton } from './remote-desktop-section-skeleton'
import { remoteDesktopViewsFor } from './remote-desktop-views'
import { useRemoteDesktopIdentity } from './use-remote-desktop-identity'
import { useRemoteDesktopPageLabels } from './use-remote-desktop-page-labels'

/**
 * A remote desktop's page before the server has read it: its tabs, name and details where a list of this browser has
 * them. Its protocol decides the tabs, so an unknown one has only the section that the address names.
 */
export const RemoteDesktopLoading = () => {
  useStartAtTop()
  const t = useTranslations('remoteDesktops.page.views')
  const view = useRouteSection(remoteDesktopViews)
  const { id } = useParams<{ id?: string }>()
  const user = useShellUser()
  const abilities = remoteDesktopAbilities(user?.permissions ?? {}, user?.isPlatformAdmin ?? false)
  const desktop = useKnownRemoteDesktop(id)
  const identityOf = useRemoteDesktopIdentity()
  const actions = useRemoteDesktopActions()
  const views = desktop
    ? remoteDesktopViewsFor(desktop, abilities)
    : remoteDesktopViews.filter(section => section === 'overview' || section === view)
  return (
    <MachinePageLayout
      loading
      page={remoteDesktopPage(view)}
      identity={desktop && identityOf(desktop, <LoadingPageRefresh />)}
      labels={useRemoteDesktopPageLabels(view)}
      sections={views.map(section => ({
        id: section,
        label: t(section),
        href: id ? remoteDesktopHref(id, section) : undefined,
        current: section === view
      }))}
      view={view}
      actions={
        desktop && (
          <MachineActionsWait waiting>
            <MachineHeaderActions
              name={desktop.name}
              primary={actions.primaryFor(desktop, abilities)}
              groups={actions.groupsFor(desktop, abilities, { page: true })}
            />
          </MachineActionsWait>
        )
      }
      viewer={<ConsolePlayerSkeleton />}
    >
      {desktop && view === 'overview' ? (
        <RemoteDesktopDetails
          desktop={desktop}
          owner={user?.isPlatformAdmin ? {} : undefined}
        />
      ) : (
        <RemoteDesktopSectionSkeleton view={view} />
      )}
    </MachinePageLayout>
  )
}

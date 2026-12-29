'use client'

import { createContext, useCallback, useContext, useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useRouteSection } from '@/hooks/use-route-section'
import { getBff } from '@/lib/http/bff'
import { updateRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { useRemoteDesktopActions } from '@/shared/machine-actions/remote-desktop/use-remote-desktop-actions'
import {
  isRemoteDesktopProtocol,
  remoteDesktopAddress,
  remoteDesktopBffPath,
  remoteDesktopHref,
  remoteDesktopListQueryKey,
  remoteDesktopPage,
  remoteDesktopQueryKey,
  remoteDesktopRecentId,
  remoteDesktopViewerHref,
  remoteDesktopViews,
  type RemoteDesktopView
} from '@/shared/model/machines/remote-desktop'
import { forgetSeenMachines } from '@/shared/model/machines/seen-machines'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { headingTileClassName, MachinePageLayout } from '@/shared/ui/device-page/machine-page-layout'
import { ScreenOnceShown } from '@/shared/ui/device-page/screen-once-shown'
import { MachineHeaderActions } from '@/shared/ui/machine-actions/machine-action-menus'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { RemoteScreen } from '@/shared/ui/remote-screen/remote-screen'
import { useProtocolName } from '../use-protocol-name'
import { remoteDesktopInput, remoteScreenId, useScreenCalls } from '../use-screen-calls'
import { RemoteDesktopStage, type ScreenObstacle } from './remote-desktop-stage'
import { remoteDesktopViewsFor } from './remote-desktop-views'
import { useRemoteDesktopPageLabels } from './use-remote-desktop-page-labels'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { SessionFiles } from '@/shared/ui/machine-files/session-files'

/** How long after a session was taken the page asks whether its screen opened: a person signs in in between. */
const openingMs = 120_000
const openingPollMs = 5_000

const isGone = (error: unknown) => error instanceof ActionResultError && error.failure.code === 'not_found'

const obstacleOf = (desktop: RemoteDesktop, mayOpen: boolean, available: boolean): ScreenObstacle | null => {
  if (!mayOpen) return 'noAccess'
  if (!available) return 'relayMissing'
  return isRemoteDesktopProtocol(desktop.protocol) ? null : 'unknownProtocol'
}

/** Nothing reports changes to a remote desktop, so it is read again only while a screen may be opening. */
const useRemoteDesktop = (initial: RemoteDesktop) => {
  const { id } = initial
  const queries = useQueryClient()
  const [opening, setOpening] = useState<{ since: number; openedAt: string | null } | null>(null)
  const query = useQuery({
    queryKey: remoteDesktopQueryKey(id),
    queryFn: ({ signal }) => getBff<RemoteDesktop>(remoteDesktopBffPath(id), signal),
    initialData: initial,
    retry: (failures, error) => failures < 1 && !isGone(error),
    refetchInterval: ({ state }) => {
      if (!opening || state.data?.lastOpenedAt !== opening.openedAt) return false
      return Date.now() - opening.since < openingMs && openingPollMs
    }
  })
  const onOpening = useCallback(() => {
    const known = queries.getQueryData<RemoteDesktop>(remoteDesktopQueryKey(id))
    setOpening({ since: Date.now(), openedAt: known?.lastOpenedAt ?? null })
  }, [queries, id])
  const onOutdated = useCallback(
    () => void queries.invalidateQueries({ queryKey: remoteDesktopQueryKey(id) }),
    [queries, id]
  )
  const onChanged = useCallback(
    async (desktop: RemoteDesktop) => {
      // An answer that is on its way can be from before the change.
      await queries.cancelQueries({ queryKey: remoteDesktopQueryKey(id) })
      queries.setQueryData(remoteDesktopQueryKey(id), desktop)
      void queries.invalidateQueries({ queryKey: remoteDesktopListQueryKey })
    },
    [queries, id]
  )
  return { query, onOpening, onOutdated, onChanged }
}

/** What the frame shares with the section below it. */
type RemoteDesktopFrameState = {
  desktop: RemoteDesktop
  owner?: { name: string | null }
  /** The files of the computer while an SSH session is open. */
  files: SessionFiles | null
  /** Opens a session, or the question that comes before it. Left out where the screen cannot open. */
  connect?: () => void
}

const RemoteDesktopFrameContext = createContext<RemoteDesktopFrameState | null>(null)

export const useRemoteDesktopFrame = () => {
  const state = useContext(RemoteDesktopFrameContext)
  if (!state) throw new Error('A remote desktop section needs its RemoteDesktopFrame.')
  return state
}

export type RemoteDesktopFrameProps = {
  initial: RemoteDesktop
  /** Whether the deployment has the stream relay that every connection goes through. */
  available: boolean
  abilities: RemoteDesktopAbilities
  owner?: { name: string | null }
  /** The open section. Without it the frame follows the address, as it does in the remote desktop's layout. */
  view?: RemoteDesktopView
  children: ReactNode
}

/**
 * A remote desktop's frame: its screen on top, which connects on a click, then the heading, sections and dialogs. The
 * layout keeps it mounted while the sections change, so a session stays open between them.
 */
export const RemoteDesktopFrame = ({
  initial,
  available,
  abilities,
  owner,
  view: shownView,
  children
}: RemoteDesktopFrameProps) => {
  const t = useTranslations('remoteDesktops')
  const router = useRouter()
  const protocolName = useProtocolName()
  const routeView = useRouteSection(remoteDesktopViews)
  const view = shownView ?? routeView
  const labels = useRemoteDesktopPageLabels(view)
  const { query, onOpening, onOutdated, onChanged } = useRemoteDesktop(initial)
  const desktop = query.data
  const { id, name, protocol } = desktop
  const calls = useScreenCalls(desktop, { onOpening, onOutdated, onChanged: abilities.create ? onChanged : undefined })
  const rename = async (wanted: string) => {
    // Read again, so that nothing that was changed meanwhile goes back to what this page knows.
    const current = await getBff<RemoteDesktop>(remoteDesktopBffPath(id))
    const input = { ...remoteDesktopInput(current), name: wanted }
    await onChanged(unwrapActionResult(await updateRemoteDesktopAction(id, input)))
  }
  const [refreshing, setRefreshing] = useState(false)
  const [files, setFiles] = useState<SessionFiles | null>(null)
  const [connectRequest, setConnectRequest] = useState(0)
  const client = useQueryClient()
  const leave = () => {
    forgetSeenMachines(client)
    router.replace(pagePath('/machines'))
  }
  const actions = useRemoteDesktopActions({ onDeleted: leave })
  const leaveGone = useEffectEvent(leave)

  const gone = isGone(query.error)
  useEffect(() => {
    if (gone) leaveGone()
  }, [gone])

  const refresh = async () => {
    setRefreshing(true)
    // Reads again too whether the stream relay is there.
    router.refresh()
    await query.refetch()
    setRefreshing(false)
  }

  useEffect(() => rememberRecentApp(remoteDesktopRecentId(id)), [id])

  const obstacle = obstacleOf(desktop, abilities.open, available)
  const screenId = remoteScreenId(desktop)
  const kind = protocolName(protocol)
  return (
    <RemoteDesktopFrameContext
      value={{
        desktop,
        owner,
        files,
        connect: obstacle === null ? () => setConnectRequest(count => count + 1) : undefined
      }}
    >
      <MachinePageLayout
        page={remoteDesktopPage(view)}
        identity={{
          key: id,
          name,
          icon: 'desktop',
          color: desktop.color ?? null,
          tile: {
            heading: (
              <MachineIconTile
                icon='desktop'
                name={name}
                color={desktop.color}
                className={headingTileClassName}
                glyphClassName='size-7'
              />
            ),
            compact: (
              <MachineIconTile
                icon='desktop'
                name={name}
                color={desktop.color}
                compact
              />
            )
          },
          badge: <span>{kind}</span>,
          textBadge: <span className='truncate text-2xs/3 text-foreground-muted'>{kind}</span>,
          detail: remoteDesktopAddress(desktop),
          onRename: abilities.create ? rename : undefined,
          refresh: (
            <PlatformPageRefreshButton
              label={t('page.refresh')}
              isRefreshing={refreshing}
              refreshResult={{ version: query.dataUpdatedAt, succeeded: !query.isError }}
              onRefresh={() => void refresh()}
            />
          )
        }}
        labels={labels}
        sections={remoteDesktopViewsFor(desktop, abilities).map(section => ({
          id: section,
          label: t(`page.views.${section}`),
          href: remoteDesktopHref(id, section),
          current: section === view
        }))}
        view={view}
        actions={
          <MachineHeaderActions
            name={name}
            primary={actions.primaryFor(desktop, abilities)}
            groups={actions.groupsFor(desktop, abilities, { page: true, available })}
          />
        }
        viewer={
          obstacle === null && isRemoteDesktopProtocol(protocol) ? (
            <ScreenOnceShown>
              <RemoteScreen
                key={screenId}
                protocol={protocol}
                name={name}
                {...calls}
                onFiles={setFiles}
                sharedFolder={screenId}
                connectAtOnce={connectRequest > 0}
                connectRequest={connectRequest}
                icon='desktop'
                viewerHref={remoteDesktopViewerHref(id)}
                dock={{ id: screenId, pageHref: remoteDesktopHref(id) }}
              />
            </ScreenOnceShown>
          ) : (
            <RemoteDesktopStage
              name={name}
              obstacle={obstacle ?? 'unknownProtocol'}
            />
          )
        }
      >
        {children}
      </MachinePageLayout>
      {actions.dialogs}
    </RemoteDesktopFrameContext>
  )
}

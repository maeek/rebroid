'use client'

import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { IconPencil, IconTrash } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import {
  remoteDesktopAddress,
  remoteDesktopBffPath,
  remoteDesktopHref,
  remoteDesktopListQueryKey,
  remoteDesktopQueryKey,
  remoteDesktopRecentId,
  remoteDesktopViewerHref
} from '@/shared/model/machines/remote-desktop'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { MachineDocumentIdentity } from '@/shared/ui/machine-icon/machine-document-identity'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { RemoteScreen } from '@/shared/ui/remote-screen/remote-screen'
import { isRemoteDesktopProtocol } from '../protocol'
import { useProtocolName } from '../use-protocol-name'
import { remoteScreenId, useScreenCalls } from '../use-screen-calls'
import { DeleteRemoteDesktopDialog } from './delete-remote-desktop-dialog'
import { EditRemoteDesktopDialog } from './edit-remote-desktop-dialog'
import { RemoteDesktopDetails } from './remote-desktop-details'
import { RemoteDesktopStage, type ScreenObstacle } from './remote-desktop-stage'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

const page = '/machines/remote/[id]'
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
  return { query, onOpening, onOutdated }
}

/** One remote desktop: its screen first, which connects on a click, then what Rebroid keeps about it. */
export const RemoteDesktopPage = ({
  initial,
  available,
  abilities,
  owner
}: {
  initial: RemoteDesktop
  /** Whether the deployment has the stream relay that every connection goes through. */
  available: boolean
  abilities: RemoteDesktopAbilities
  owner?: { name: string | null }
}) => {
  const t = useTranslations('remoteDesktops')
  const router = useRouter()
  const queries = useQueryClient()
  const protocolName = useProtocolName()
  const { query, onOpening, onOutdated } = useRemoteDesktop(initial)
  const desktop = query.data
  const { id, name, protocol } = desktop
  const calls = useScreenCalls(desktop, { onOpening, onOutdated })
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const gone = isGone(query.error)
  const leave = useEffectEvent(() => router.replace(pagePath('/machines')))
  useEffect(() => {
    if (gone) leave()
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
  return (
    <StandardPage>
      <MachineDocumentIdentity
        title={name}
        icon='desktop'
      />
      <PageHeader
        page={page}
        title={name}
        description={`${protocolName(protocol)} · ${remoteDesktopAddress(desktop)}`}
        leading={<MachineIconTile icon='desktop' />}
        breadcrumbRefresh={
          <PlatformPageRefreshButton
            label={t('page.refresh')}
            isRefreshing={refreshing}
            refreshResult={{ version: query.dataUpdatedAt, succeeded: !query.isError }}
            onRefresh={() => void refresh()}
          />
        }
        actions={
          abilities.create ? (
            <>
              <Button
                variant='secondary'
                onClick={() => setEditing(true)}
              >
                <IconPencil aria-hidden />
                {t('edit.action')}
              </Button>
              <Button
                variant='secondary'
                onClick={() => setDeleting(true)}
              >
                <IconTrash aria-hidden />
                {t('delete.action')}
              </Button>
            </>
          ) : null
        }
      />
      <PageContent>
        {obstacle === null && isRemoteDesktopProtocol(protocol) ? (
          <RemoteScreen
            key={screenId}
            protocol={protocol}
            name={name}
            {...calls}
            connectAtOnce={false}
            icon='desktop'
            viewerHref={remoteDesktopViewerHref(id)}
            dock={{ id: screenId, pageHref: remoteDesktopHref(id) }}
          />
        ) : (
          <RemoteDesktopStage
            name={name}
            obstacle={obstacle ?? 'unknownProtocol'}
          />
        )}
        <RemoteDesktopDetails
          desktop={desktop}
          owner={owner}
        />
      </PageContent>
      {abilities.create ? (
        <>
          <EditRemoteDesktopDialog
            desktop={desktop}
            open={editing}
            onOpenChange={setEditing}
            onSaved={saved => {
              queries.setQueryData(remoteDesktopQueryKey(id), saved)
              void queries.invalidateQueries({ queryKey: remoteDesktopListQueryKey })
              setEditing(false)
              toast({ title: t('edit.saved', { name: saved.name }), variant: 'success' })
            }}
          />
          <DeleteRemoteDesktopDialog
            desktop={desktop}
            open={deleting}
            onOpenChange={setDeleting}
            onDeleted={() => {
              void queries.invalidateQueries({ queryKey: remoteDesktopListQueryKey })
              toast({ title: t('delete.deleted', { name }), variant: 'success' })
              router.replace(pagePath('/machines'))
            }}
          />
        </>
      ) : null}
    </StandardPage>
  )
}

export const RemoteDesktopPageFailure = ({ requestId }: { requestId?: string }) => {
  const t = useTranslations('remoteDesktops.page')
  return (
    <StandardPage>
      <PageHeader page={page} />
      <PageContent>
        <PageLoadFailure
          requestId={requestId}
          title={t('loadFailed.title')}
          description={t('loadFailed.description')}
          backAction={{ label: t('backToMachines'), href: pagePath('/machines'), variant: 'ghost' }}
        />
      </PageContent>
    </StandardPage>
  )
}

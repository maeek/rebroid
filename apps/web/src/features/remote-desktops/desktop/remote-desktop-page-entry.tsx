import { cache, Suspense, type ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktop, readRemoteDesktops } from '@/server/orchestrator/remote-desktops/reads'
import { streamed } from '@/server/streamed'
import { getOwnerDisplayName, getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { PageTop } from '@/shared/ui/page/page-top'
import { RemoteDesktopFrame } from './remote-desktop-frame'
import { RemoteDesktopLoading } from './remote-desktop-loading'
import { RemoteDesktopPageFailure } from './remote-desktop-page'
import { RemoteDesktopRouteSection } from './remote-desktop-section'
import { remoteDesktopViewsFor } from './remote-desktop-views'
import type { RemoteDesktopView } from '@/shared/model/machines/remote-desktop'

type RemoteDesktopRouteParams = Promise<{ id: string }>

/** One read of the remote desktop per request, shared by its layout and the section below it. */
const readRemoteDesktopPage = cache(async (id: string) =>
  readOrchestratorPage(() => readRemoteDesktop(id), { allowMissing: true })
)

/** Reads the remote desktop with the account's own scope: one it may not see does not exist for it. */
export const RemoteDesktopFrameContent = async ({
  params,
  children
}: {
  params: RemoteDesktopRouteParams
  children: ReactNode
}) => {
  await requireFeature('feature.remote-desktops')
  const [{ id }, user] = await Promise.all([params, getCurrentUserContext()])
  const abilities = remoteDesktopAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const [read, available] = await Promise.all([
    readRemoteDesktopPage(id),
    // Only the list says whether the stream relay is there. Without the answer the screen says so itself.
    streamed(readOrchestratorPage(readRemoteDesktops).then(answer => !answer.ok || answer.data.available))
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok) return <RemoteDesktopPageFailure requestId={read.failure.requestId} />

  const { ownerUserId } = read.data
  const ownerNames = getVisibleOwnerDisplayNames(user, [ownerUserId])
  return (
    <RemoteDesktopFrame
      key={id}
      initial={read.data}
      available={available}
      abilities={abilities}
      owner={user.isPlatformAdmin ? { name: getOwnerDisplayName(ownerNames, ownerUserId) } : undefined}
    >
      <RemoteDesktopRouteSection abilities={abilities}>{children}</RemoteDesktopRouteSection>
    </RemoteDesktopFrame>
  )
}

/**
 * The layout of `/machines/remote/<id>`: the screen, heading and sections, read once and kept while the sections
 * change. It awaits nothing before its fallback, so opening a remote desktop never holds up the navigation.
 */
export const RemoteDesktopFrameEntry = ({
  params,
  children
}: {
  params: RemoteDesktopRouteParams
  children: ReactNode
}) => (
  <Suspense fallback={<RemoteDesktopLoading />}>
    <RemoteDesktopFrameContent params={params}>{children}</RemoteDesktopFrameContent>
  </Suspense>
)

/** The page of one section, below the frame its layout keeps. The frame draws the section itself. */
export const remoteDesktopSectionPage =
  (view: RemoteDesktopView) =>
  async ({ params }: { params: RemoteDesktopRouteParams }) => {
    await requireFeature('feature.remote-desktops')
    const [{ id }, user] = await Promise.all([params, getCurrentUserContext()])
    const abilities = remoteDesktopAbilities(user.permissions, user.isPlatformAdmin)
    if (!abilities.view) notFound()
    if (view !== 'overview') {
      const read = await readRemoteDesktopPage(id)
      // A section that the connection does not have has no page. The frame reports a read that failed.
      if (read.ok && !remoteDesktopViewsFor(read.data, abilities).includes(view)) notFound()
    }
    return <PageTop />
  }

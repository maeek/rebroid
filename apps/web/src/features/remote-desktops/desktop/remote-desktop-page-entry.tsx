import { notFound } from 'next/navigation'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readOrchestratorPage } from '@/server/orchestrator/orchestrator-page-read'
import { readRemoteDesktop, readRemoteDesktops } from '@/server/orchestrator/remote-desktops/reads'
import { getOwnerDisplayName, getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { RemoteDesktopPage, RemoteDesktopPageFailure } from './remote-desktop-page'

/** Reads the remote desktop with the account's own scope: one it may not see does not exist for it. */
export const RemoteDesktopPageEntry = async ({ params }: { params: Promise<{ id: string }> }) => {
  await requireFeature('feature.remote-desktops')
  const [{ id }, user] = await Promise.all([params, getCurrentUserContext()])
  const abilities = remoteDesktopAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) notFound()
  const [read, list] = await Promise.all([
    readOrchestratorPage(() => readRemoteDesktop(id), { allowMissing: true }),
    // Only the list says whether the stream relay is there. Without the answer the screen says so itself.
    readOrchestratorPage(readRemoteDesktops)
  ])
  if (!read.ok && read.failure.kind === 'missing') notFound()
  if (!read.ok) return <RemoteDesktopPageFailure requestId={read.failure.requestId} />

  const { ownerUserId } = read.data
  const ownerNames = getVisibleOwnerDisplayNames(user, [ownerUserId])
  return (
    <RemoteDesktopPage
      key={id}
      initial={read.data}
      available={!list.ok || list.data.available}
      abilities={abilities}
      owner={user.isPlatformAdmin ? { name: getOwnerDisplayName(ownerNames, ownerUserId) } : undefined}
    />
  )
}

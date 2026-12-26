import {
  workspaceStreamEndReasons,
  type WorkspaceStreamEndReason
} from '@rebroid/core/contracts/container-workspace-values'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { containerWorkspacesBffPath } from '@/shared/model/machines/container-workspace'
import { isAccessRefusal, type ConsoleClosure, type ConsoleSession } from '@/shared/ui/console-player/console-session'
import type { ContainerWorkspaceStream } from '@/shared/contracts/container-workspaces'
import type { MachineFileSource } from '@/shared/ui/machine-files/machine-files-panel'
import type { MachineFiles } from '@rebroid/core/contracts/machine-files'

/** What belongs to a session and stays out of the player's state: a ticket opens one stream, so it is taken once. */
const openings = new WeakMap<
  ConsoleSession,
  { number: number; ticket: string | null; uploads: boolean; downloads: boolean }
>()
let opened = 0

/** Asks for a stream of a workspace. The session's `url` is the page to frame, which never holds the ticket. */
export const openWorkspaceStream = async (workspaceId: string, signal: AbortSignal): Promise<ConsoleSession> => {
  const { framePath, ticket, rights, offers } = await sendBff<ContainerWorkspaceStream>(
    `${containerWorkspacesBffPath}/${encodeURIComponent(workspaceId)}/streams`,
    {},
    'POST',
    signal
  )
  const session: ConsoleSession = {
    url: framePath,
    // Control brings the clipboard and files with it, unless the workspace has them switched off.
    capabilities: { control: rights.control, clipboard: rights.control && offers.clipboard },
    pointer: 'tablet'
  }
  opened += 1
  openings.set(session, {
    number: opened,
    ticket,
    uploads: rights.control && offers.uploads,
    downloads: rights.control && offers.downloads
  })
  return session
}

/** Tells the streams of one workspace apart, which all have the same address. */
export const streamNumber = (session: ConsoleSession) => openings.get(session)?.number

/** Whether a stream takes files. */
export const streamTakesFiles = (session: ConsoleSession) => openings.get(session)?.uploads ?? false

/** Whether the workspace of a stream gives the files in its Downloads folder. */
export const streamGivesFiles = (session: ConsoleSession) => openings.get(session)?.downloads ?? false

/** The files a workspace shares. They come through the console and not over the stream. */
export const workspaceFileSource = (workspaceId: string): MachineFileSource => {
  const path = `${containerWorkspacesBffPath}/${encodeURIComponent(workspaceId)}/files`
  const query = (value: string) => new URLSearchParams({ path: value }).toString()
  return {
    root: 'Downloads',
    queryKey: ['container-files', workspaceId],
    list: (folder, signal) => getBff<MachineFiles>(`${path}?${query(folder)}`, signal),
    downloadHref: file => `${path}/content?${query(file)}`
  }
}

/** The ticket of a session, the first time only. */
export const takeTicket = (session: ConsoleSession) => {
  const opening = openings.get(session)
  if (!opening) return null
  const { ticket } = opening
  opening.ticket = null
  return ticket
}

/** Why a workspace gave no stream, where the screen has words of its own for it. */
type StreamRefusal = 'session-limit' | 'no-access' | 'relay-unavailable' | 'needs-https' | 'feature-off' | 'not-running'

const refusalForKey: Record<string, StreamRefusal> = {
  'errors.orchestrator.workspace_session_limit': 'session-limit',
  'errors.orchestrator.workspace_relay_unavailable': 'relay-unavailable',
  'errors.orchestrator.workspace_not_running': 'not-running',
  'errors.orchestrator.feature_disabled': 'feature-off',
  'errors.containerWorkspaces.streamNeedsHttps': 'needs-https'
}

export const streamRefusalOf = (error: unknown): StreamRefusal | null => {
  if (isAccessRefusal(error)) return 'no-access'
  if (!(error instanceof ActionResultError)) return null
  const { messageKey, status } = error.failure
  // The web app's own 404 is the feature, and has no words. A workspace that is gone comes with the orchestrator's.
  if (!messageKey) return status === 404 ? 'feature-off' : null
  return refusalForKey[messageKey] ?? null
}

/** What the player's connection makes of the end of a stream: without the client there is nothing to try again. */
export const closeReasonOf = (reason: string) => (reason === 'client_failed' ? 'protocol_error' : reason)

type StreamEnding = WorkspaceStreamEndReason | 'client_failed' | 'lost'

/** The words for a closed stream. */
export const streamEndingOf = (closure: ConsoleClosure): StreamEnding => {
  if (closure === 'protocol_error') return 'client_failed'
  return workspaceStreamEndReasons.find(reason => reason === closure) ?? 'lost'
}

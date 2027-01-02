import { ActionResultError } from '@/shared/actions/action-result'
import type { RemoteDesktopOptions, RemoteDesktopTarget } from '@/shared/contracts/remote-desktops'

/**
 * The connection as it is now, or a failure when a sign-in was typed for another one: for another computer, from
 * another agent, or for another start command of an SSH connection.
 */
export const sameTarget = <T extends RemoteDesktopTarget & { options: RemoteDesktopOptions }>(
  meant: RemoteDesktopTarget & { command: string },
  current: T | undefined
): T => {
  if (
    current?.protocol === meant.protocol &&
    current.host === meant.host &&
    current.port === meant.port &&
    current.hostId === meant.hostId &&
    (meant.protocol !== 'ssh' || current.options.command === meant.command)
  )
    return current
  throw new ActionResultError({
    message: 'The remote desktop has another address, protocol or start command now.',
    messageKey: 'errors.remoteDesktops.targetChanged',
    code: 'conflict',
    status: 409,
    requestId: 'local'
  })
}

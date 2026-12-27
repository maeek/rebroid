import { ActionResultError } from '@/shared/actions/action-result'
import type { RemoteDesktopTarget } from '@/shared/contracts/remote-desktops'

/** The connection as it is now, or a failure when it leads to another computer than the one a sign-in was typed for. */
export const sameTarget = <T extends RemoteDesktopTarget>(meant: RemoteDesktopTarget, current: T | undefined): T => {
  if (current?.protocol === meant.protocol && current.host === meant.host && current.port === meant.port) return current
  throw new ActionResultError({
    message: 'The remote desktop leads to another address or uses another protocol now.',
    messageKey: 'errors.remoteDesktops.targetChanged',
    code: 'conflict',
    status: 409,
    requestId: 'local'
  })
}

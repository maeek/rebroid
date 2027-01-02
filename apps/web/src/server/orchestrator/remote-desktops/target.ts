import { remoteDesktopLimits, remoteDesktopProtocols } from '@rebroid/core/contracts/remote-desktop-values'
import { askSignInField } from '@rebroid/core/contracts/remote-desktops'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import type { RemoteDesktopTarget } from '@/shared/contracts/remote-desktops'

/** The computer a browser means: what its person types is for this one. `host` is null for an address the host finds. */
export const remoteDesktopTargetSchema = z.strictObject({
  protocol: z.enum(remoteDesktopProtocols),
  host: z.string().min(1).max(remoteDesktopLimits.host).nullable(),
  port: z.int().min(1).max(65_535)
})

/** What a browser sends to open a remote desktop of its own. */
export const remoteDesktopSessionInput = z.strictObject({
  ...remoteDesktopTargetSchema.shape,
  hostId: z.string().min(1).max(64),
  askSignIn: askSignInField
})

/**
 * Refuses a session on another computer than the browser means. Changing where an entry leads ends its open sessions,
 * but a browser that had none then, such as one that slept, would connect again with what was typed for the old one.
 *
 * Call it with an entry read after the mint. A change before that read shows here, and a later one ends the session.
 */
export const assertSameTarget = (meant: RemoteDesktopTarget, current: RemoteDesktopTarget) => {
  if (
    meant.protocol === current.protocol &&
    meant.host === current.host &&
    meant.port === current.port &&
    meant.hostId === current.hostId
  )
    return
  throw new PublicActionError('The remote desktop leads to another address or uses another protocol now.', {
    code: 'conflict',
    status: 409,
    messageKey: 'errors.remoteDesktops.targetChanged'
  })
}

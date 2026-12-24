import { createConsoleSessionSchema } from '@rebroid/core/virtual-machines/console'
import 'server-only'
import { z } from 'zod'
import { isCurrentAccountSession } from '@/server/auth/account-sessions'
import { getCurrentSessionIdentity } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { browserOriginSocketUrl } from '@/server/orchestrator/browser-stream-url'
import { hasPendingViewerRevocation } from '@/server/persistence/web-maintenance-repository'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'
import { assertRemoteDesktopAccess, createRemoteDesktopSession } from './rdp'
import type { VirtualMachineConsoleSession } from '@/shared/contracts/virtual-machines'
import type { VmConsoleCapabilities } from '@/shared/permissions/vm-console'

const consoleSessionPath = /^\/console\/vm\/sessions\/[0-9a-f-]{36}$/

/** What the browser chooses about its session. The capabilities are the account's, never the browser's. */
const sessionChoiceSchema = createConsoleSessionSchema.omit({ capabilities: true })

const staleConsoleGrant = () =>
  new PublicActionError('Console authorization changed. Refresh and try again.', {
    code: 'forbidden',
    status: 403,
    messageKey: 'errors.virtualMachines.consoleAuthorizationChanged'
  })

const assertRevocationComplete = (userId: string) => {
  if (hasPendingViewerRevocation(userId, 'vm-console')) {
    throw new PublicActionError('Console access is being updated. Try again shortly.', {
      code: 'upstream_unavailable',
      status: 503,
      messageKey: 'errors.virtualMachines.consoleAccessUpdating'
    })
  }
}

const capabilitiesLost = (before: VmConsoleCapabilities, after: VmConsoleCapabilities) =>
  (before.control && !after.control) || (before.clipboard && !after.clipboard)

/**
 * Takes a console session for the browser. The account, the feature, the permission and any pending revocation are
 * checked before the mint and again after it: a change in between answers 403 without the URL and closes the
 * session that was just minted.
 */
export const mintConsoleSession = async (
  hostIdParam: string,
  uuidParam: string,
  readChoice: () => Promise<unknown>
): Promise<VirtualMachineConsoleSession> => {
  const { caller, abilities } = await authorizeVirtualMachines('openConsole')
  const hostId = parseRouteInput(routeResourceId, hostIdParam, 'Invalid host.')
  const uuid = parseRouteInput(z.uuid(), uuidParam, 'Invalid machine.')
  const { protocol, duringAutomation } = parseRouteInput(
    sessionChoiceSchema,
    (await readChoice()) ?? {},
    'Invalid console session.'
  )
  if (protocol === 'rdp') assertRemoteDesktopAccess(abilities.console)
  const identity = await getCurrentSessionIdentity()
  if (identity.userId !== caller.userId) throw staleConsoleGrant()
  assertRevocationComplete(caller.userId)

  const minted =
    protocol === 'rdp'
      ? await createRemoteDesktopSession(caller, hostId, uuid, abilities.console, duringAutomation)
      : await client.createConsoleSession(caller, hostId, uuid, abilities.console)

  const account = await userService.getUserById(caller.userId)
  const current = account ? virtualMachineAbilities(account.effectivePermissions, account.isPlatformAdmin) : undefined
  if (
    !account ||
    !current ||
    account.disabled ||
    account.passwordChangeRequired ||
    (caller.scope === 'all') !== account.isPlatformAdmin ||
    !current.openConsole ||
    capabilitiesLost(abilities.console, current.console) ||
    !isCurrentAccountSession(account, identity) ||
    hasPendingViewerRevocation(caller.userId, 'vm-console')
  ) {
    await revokeViewerSessionsForUsers([caller.userId], undefined, 'vm-console').catch(() => undefined)
    throw staleConsoleGrant()
  }

  if (!consoleSessionPath.test(minted.path)) {
    throw new PublicActionError('The console session is not available.', {
      code: 'upstream_error',
      status: 502,
      messageKey: 'errors.virtualMachines.consoleSessionUnavailable'
    })
  }
  return {
    url: await browserOriginSocketUrl(minted.path),
    protocol: minted.protocol,
    expiresAt: minted.expiresAt,
    capabilities: minted.capabilities,
    clipboard: minted.clipboard,
    pointer: minted.pointer
  }
}

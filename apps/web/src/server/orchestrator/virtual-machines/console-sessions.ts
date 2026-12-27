import { createConsoleSessionSchema } from '@rebroid/core/virtual-machines/console'
import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { mintForBrowserSession } from '@/server/orchestrator/browser-session-mint'
import { browserOriginSocketUrl } from '@/server/orchestrator/browser-stream-url'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { authorizeVirtualMachines } from './caller'
import { orchestratorVirtualMachinesClient as client } from './client'
import { assertFullConsoleAccess, createRemoteDesktopSession } from './rdp'
import type { VirtualMachineConsoleSession } from '@/shared/contracts/virtual-machines'
import type { VmConsoleCapabilities } from '@/shared/permissions/vm-console'

const consoleSessionPath = /^\/console\/vm\/sessions\/[0-9a-f-]{36}$/

/** What the browser chooses about its session. The capabilities are the account's, never the browser's. */
const sessionChoiceSchema = createConsoleSessionSchema.omit({ capabilities: true })

const capabilitiesLost = (before: VmConsoleCapabilities, after: VmConsoleCapabilities) =>
  (before.control && !after.control) || (before.clipboard && !after.clipboard)

/** Mints a session of a machine for the browser and returns the address it opens. */
export const mintForBrowser = async <Session extends { path: string }>(
  { caller, abilities }: Pick<Awaited<ReturnType<typeof authorizeVirtualMachines>>, 'caller' | 'abilities'>,
  mint: () => Promise<Session>
): Promise<{ session: Session; url: string }> => {
  const session = await mintForBrowserSession(
    {
      caller,
      kind: 'vm-console',
      stillAllowed: account => {
        const current = virtualMachineAbilities(account.effectivePermissions, account.isPlatformAdmin)
        return current.openConsole && !capabilitiesLost(abilities.console, current.console)
      },
      updating: {
        message: 'Console access is being updated. Try again shortly.',
        messageKey: 'errors.virtualMachines.consoleAccessUpdating'
      },
      stale: {
        message: 'Console authorization changed. Refresh and try again.',
        messageKey: 'errors.virtualMachines.consoleAuthorizationChanged'
      }
    },
    mint
  )

  if (!consoleSessionPath.test(session.path)) {
    throw new PublicActionError('The console session is not available.', {
      code: 'upstream_error',
      status: 502,
      messageKey: 'errors.virtualMachines.consoleSessionUnavailable'
    })
  }
  return { session, url: await browserOriginSocketUrl(session.path) }
}

/** Takes a session of the machine's console or of RDP for the browser. */
export const mintConsoleSession = async (
  hostIdParam: string,
  uuidParam: string,
  readChoice: () => Promise<unknown>
): Promise<VirtualMachineConsoleSession> => {
  const authorized = await authorizeVirtualMachines('openConsole')
  const { caller, abilities } = authorized
  const hostId = parseRouteInput(routeResourceId, hostIdParam, 'Invalid host.')
  const uuid = parseRouteInput(z.uuid(), uuidParam, 'Invalid machine.')
  const { protocol, ...choice } = parseRouteInput(
    sessionChoiceSchema,
    (await readChoice()) ?? {},
    'Invalid console session.'
  )
  if (protocol === 'rdp') assertFullConsoleAccess(abilities.console)

  const { session, url } = await mintForBrowser(authorized, () =>
    protocol === 'rdp'
      ? createRemoteDesktopSession(caller, hostId, uuid, { capabilities: abilities.console, ...choice })
      : client.createConsoleSession(caller, hostId, uuid, abilities.console)
  )
  return {
    url,
    protocol: session.protocol,
    expiresAt: session.expiresAt,
    capabilities: session.capabilities,
    clipboard: session.clipboard,
    pointer: session.pointer,
    signIn: session.signIn
  }
}

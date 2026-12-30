import { dockerTerminalAuthorizationHeaders } from '@rebroid/core/access/headers'
import { checkOpenSession, signedInBrowser } from '@/server/auth/open-session'
import { internalRouteHeaders, runInternalRoute } from '@/server/http/internal-route'
import { recordTerminalDenied, terminalContainerId } from '@/server/orchestrator/platform/terminal-activity'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'

/**
 * The orchestrator asks whether a browser may have a terminal, and asks again while it is open. It checks its Docker
 * feature itself.
 */
export const GET = (request: Request) =>
  runInternalRoute(request, {
    handle: async () => {
      const session = await checkOpenSession(await signedInBrowser(), {
        allows: account => hasDockerTerminalPrivilege(account, dockerOpenTerminal),
        onDenied: account => {
          // Absent on the checks of an open terminal, whose end is reported by itself.
          const opening = terminalContainerId.safeParse(
            request.headers.get(dockerTerminalAuthorizationHeaders.container)
          )
          if (opening.success) recordTerminalDenied(account, opening.data)
        }
      })
      if (session.refusal) return session.refusal
      return Response.json(
        { userId: session.account.id, accountSessionId: session.accountSessionId },
        { headers: internalRouteHeaders }
      )
    }
  })

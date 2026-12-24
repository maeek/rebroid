import { dockerTerminalAuthorizationHeaders } from '@rebroid/core/access/headers'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { internalRouteHeaders, internalStatus, runInternalRoute } from '@/server/http/internal-route'
import { recordTerminalDenied, terminalContainerId } from '@/server/orchestrator/platform/terminal-activity'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'

export const GET = (request: Request) =>
  runInternalRoute(request, {
    handle: async () => {
      const current = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()]).catch(() => null)
      if (!current) return internalStatus(403)

      const [account, session] = current
      if (!hasDockerTerminalPrivilege(account, dockerOpenTerminal)) {
        // Absent on the checks of an open terminal, whose end is reported by itself.
        const opening = terminalContainerId.safeParse(request.headers.get(dockerTerminalAuthorizationHeaders.container))
        if (opening.success) recordTerminalDenied(account, opening.data)
        return internalStatus(403)
      }

      return Response.json(
        { userId: account.id, accountSessionId: session.sessionId },
        { headers: internalRouteHeaders }
      )
    }
  })

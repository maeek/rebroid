import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import { internalRouteHeaders, internalStatus, runInternalRoute } from '@/server/http/internal-route'
import { dockerOpenTerminal, hasDockerTerminalPrivilege } from '@/shared/permissions/docker-terminal'

export const GET = (request: Request) =>
  runInternalRoute(request, {
    handle: async () => {
      const current = await Promise.all([getCurrentUser(), getCurrentSessionIdentity()]).catch(() => null)
      if (!current || !hasDockerTerminalPrivilege(current[0], dockerOpenTerminal)) return internalStatus(403)

      const [account, session] = current
      return Response.json(
        { userId: account.id, accountSessionId: session.sessionId },
        { headers: internalRouteHeaders }
      )
    }
  })

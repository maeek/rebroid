import 'server-only'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteInput } from '@/server/http/route-input'
import { mintForBrowserSession } from '@/server/orchestrator/browser-session-mint'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { recordWorkspaceEvent } from './audit'
import { authorizeContainerWorkspaces } from './caller'
import { containerWorkspacesClient as client } from './client'
import type { ContainerWorkspaceStream } from '@/shared/contracts/container-workspaces'

/** Takes a ticket for the screen of a workspace. Only the edge serves screens, and only over HTTPS. */
export const mintWorkspaceStream = async (idParam: string, overHttps: boolean): Promise<ContainerWorkspaceStream> => {
  const { user, caller, abilities } = await authorizeContainerWorkspaces('open')
  const id = parseRouteInput(z.uuid(), idParam, 'Invalid container.')
  const rights = { control: abilities.control }
  const minted = await mintForBrowserSession(
    {
      caller,
      kind: 'container-workspace',
      stillAllowed: account => {
        const { open, control } = containerWorkspaceAbilities(account.effectivePermissions, account.isPlatformAdmin)
        return open && (control || !rights.control)
      },
      updating: {
        message: 'Access to containers is being updated. Try again shortly.',
        messageKey: 'errors.containerWorkspaces.accessUpdating'
      }
    },
    ({ sessionId }) => {
      if (!overHttps) {
        throw new PublicActionError('Container screens need HTTPS, and this address does not use it.', {
          code: 'conflict',
          status: 409,
          messageKey: 'errors.containerWorkspaces.streamNeedsHttps'
        })
      }
      return client.createStream(caller, id, { accountSessionId: sessionId, rights })
    }
  )

  // The path goes into the address of a frame, so it is this one and nothing else the orchestrator might answer.
  if (minted.path !== `/w/${id}/`) {
    throw new PublicActionError('The screen of the container is not available.', {
      code: 'upstream_error',
      status: 502,
      messageKey: 'errors.containerWorkspaces.streamUnavailable'
    })
  }
  recordWorkspaceEvent(user, 'open', { id }, rights)
  return {
    framePath: minted.path,
    ticket: minted.ticket,
    rights,
    offers: minted.offers,
    expiresAt: minted.expiresAt
  }
}

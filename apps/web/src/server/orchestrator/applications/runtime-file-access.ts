import { PublicActionError } from '@/server/errors/public-action-error'
import { resolveRuntimeFileAccess } from '@/shared/permissions/runtime-files'
import { assertCanUseOwnedApplicationRuntime, ownedRuntimeMessage } from './actions/common/action-helpers'

export const assertCanTransferApplicationFiles = (id: string) =>
  assertCanUseOwnedApplicationRuntime(id, ownedRuntimeMessage, {
    response: 'api',
    authorize(user) {
      if (!resolveRuntimeFileAccess(user.permissions).canTransferFiles)
        throw new PublicActionError('You do not have permission to transfer files.', { code: 'forbidden', status: 403 })
    }
  })

export const assertCanManageApplicationFiles = (id: string) =>
  assertCanUseOwnedApplicationRuntime(id, ownedRuntimeMessage, {
    authorize(user) {
      if (!resolveRuntimeFileAccess(user.permissions).canManageFiles)
        throw new PublicActionError('You do not have permission to manage files.', { code: 'forbidden', status: 403 })
    }
  })

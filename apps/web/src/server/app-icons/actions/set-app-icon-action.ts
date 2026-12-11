'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import {
  requireOwnedRuntimeContext,
  ownedRuntimeMessage
} from '@/server/orchestrator/applications/actions/common/action-helpers'
import { revalidateAppIconPaths } from '../shared'
import { maxAppIconRequestBytes, removeStoredAppIcon, setStoredAppIcon } from '../store'

const iconMessage = 'App icons must be PNG, JPEG, or WebP image data no larger than 2 MB.'
const appIconInput = z.object({
  appId: actionId,
  icon: z.string().min(1).max(maxAppIconRequestBytes).startsWith('data:').nullable()
})

export const setAppIconAction = async (id: string, requestedIcon: string | null) =>
  runSafeAction(
    async () => {
      const { appId, icon } = parseActionInput(
        appIconInput,
        { appId: id, icon: requestedIcon },
        { message: iconMessage, fieldMessages: { icon: iconMessage } }
      )
      await requireOwnedRuntimeContext(appId, ownedRuntimeMessage)
      let savedIcon = null
      if (icon === null) await removeStoredAppIcon(appId)
      else savedIcon = await setStoredAppIcon(appId, icon)
      revalidateAppIconPaths(appId)
      return savedIcon
    },
    {
      fallbackMessage: requestedIcon === null ? 'Could not remove the icon.' : 'Could not save the icon.',
      logLabel: 'setAppIconAction failed'
    }
  )

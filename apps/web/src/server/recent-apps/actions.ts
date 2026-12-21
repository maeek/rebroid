'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { getRecentAppUser, recentAppInput } from './recent-app-access'
import { dismissStoredRecentApp } from './store'

export const dismissRecentAppAction = async (id: string) =>
  runSafeAction(
    async () => {
      const { appId } = parseActionInput(recentAppInput, { appId: id })
      const user = await getRecentAppUser(appId)
      dismissStoredRecentApp(user.ownerUserId, appId)
    },
    { fallbackMessage: 'Could not remove the app from recent.' }
  )

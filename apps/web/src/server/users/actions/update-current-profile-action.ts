'use server'

import { revalidatePath } from 'next/cache'
import { runSafeAction } from '@/server/actions/safe-action'
import { getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { parseActionInput, userEditorInputSchema } from '@/server/auth/user-action-inputs'
import { pagePath } from '@/shared/navigation/path'

const profileInputSchema = userEditorInputSchema.pick({ avatarDataUrl: true }).required()

export const updateCurrentProfileAction = async (input: { avatarDataUrl: string | null }) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      const { avatarDataUrl } = parseActionInput(profileInputSchema, input)
      const updated = await userService.updateOwnProfile(user.id, { avatarDataUrl })
      revalidatePath(pagePath('/machines'))
      return updated
    },
    { fallbackMessage: 'Could not update profile.', logLabel: 'updateCurrentProfileAction failed' }
  )

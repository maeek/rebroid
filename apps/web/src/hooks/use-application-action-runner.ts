'use client'

import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'

export const useApplicationActionRunner = () => {
  const failureText = useFailureText()
  const router = useRouter()
  const { run, pending } = useAction()

  const runAction = (action: () => Promise<unknown>, title: string) =>
    run(
      async () => {
        await action()
        router.refresh()
      },
      {
        failed: async error => {
          if (error instanceof ActionResultError && error.failure.code === 'unauthenticated')
            await signOut({ callbackUrl: pagePath('/login'), redirect: true })
          else failureText.toast(title, error)
        }
      }
    )

  return { isRunningAction: pending, runAction }
}

'use client'

import { useRouter } from 'next/navigation'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { signOut } from '@/lib/http/account-session'
import { ActionResultError } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'

export const useApplicationActionRunner = <Key = never>() => {
  const failureText = useFailureText()
  const router = useRouter()
  const { run, pending, pendingKey } = useAction<Key>()

  const runAction = (action: () => Promise<unknown>, title: string, key?: Key) =>
    run(
      async () => {
        await action()
        router.refresh()
      },
      {
        key,
        failed: async error => {
          if (error instanceof ActionResultError && error.failure.code === 'unauthenticated')
            await signOut(pagePath('/login'))
          else failureText.toast(title, error)
        }
      }
    )

  return { isRunningAction: pending, runningAction: pendingKey, runAction }
}

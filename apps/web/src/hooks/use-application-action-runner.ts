'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'

export const useApplicationActionRunner = () => {
  const failureText = useFailureText()
  const router = useRouter()
  const [isRunningAction, setIsRunningAction] = useState(false)

  const runAction = async (action: () => Promise<unknown>, title: string) => {
    setIsRunningAction(true)
    try {
      await action()
      router.refresh()
      return true
    } catch (error) {
      if (error instanceof ActionResultError && error.failure.code === 'unauthenticated') {
        await signOut({ callbackUrl: pagePath('/login'), redirect: true })
        return false
      }

      failureText.toast(title, error)
      return false
    } finally {
      setIsRunningAction(false)
    }
  }

  return { isRunningAction, runAction }
}

'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { toastFailure } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'

export const useApplicationActionRunner = () => {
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
        await signOut({ callbackUrl: '/login', redirect: true })
        return false
      }

      toastFailure(title, error)
      return false
    } finally {
      setIsRunningAction(false)
    }
  }

  return { isRunningAction, runAction }
}

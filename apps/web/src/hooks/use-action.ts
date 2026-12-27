'use client'

import { useCallback, useRef, useState } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'

/** A failed action, as the dialog or form that started it shows it. */
export interface ActionFailure {
  /** One line in the language of the page, with the support reference. */
  message: string
  requestId?: string
  /** What the server answered, such as errors of single fields. Missing when no answer came. */
  details?: ActionError
}

interface ActionOptions<Key> {
  /** What the action works on, for a list whose rows show which one is busy. */
  key?: Key
  /**
   * What a failure does. A title shows a toast, a function handles the failure itself and may throw it on.
   * Without it the failure is kept in `failure` until the next run.
   */
  failed?: string | ((error: unknown) => void | Promise<void>)
  /** The text of a failure that brings none of its own. */
  fallback?: string
}

/**
 * Runs one action at a time and keeps what the page shows about it. A call while one runs is ignored, also a second
 * click before the page has rendered again, so actions that may overlap need a hook each.
 *
 * The operation throws when it fails: pass the result of a Server Action through `unwrapActionResult`. What follows a
 * success belongs in the operation, so that the action stays pending until it is done. `run` resolves to whether the
 * operation completed. A redirect of Next, such as to the sign-in, is not a failure and goes on to its router.
 */
export const useAction = <Key = never>() => {
  const failureText = useFailureText()
  const running = useRef(false)
  const [current, setCurrent] = useState<{ key?: Key } | null>(null)
  const [failure, setFailure] = useState<ActionFailure | null>(null)

  const run = useCallback(
    async (operation: () => Promise<unknown>, { key, failed, fallback }: ActionOptions<Key> = {}): Promise<boolean> => {
      if (running.current) return false
      running.current = true
      setCurrent({ key })
      setFailure(null)
      try {
        await operation()
        return true
      } catch (cause) {
        unstable_rethrow(cause)
        if (typeof failed === 'function') await failed(cause)
        else if (failed === undefined)
          setFailure({
            message: failureText.message(cause, fallback),
            requestId: failureText.describe(cause).requestId,
            details: cause instanceof ActionResultError ? cause.failure : undefined
          })
        else toast({ title: failed, ...failureText.toastFields(cause, fallback), variant: 'danger' })
        return false
      } finally {
        running.current = false
        setCurrent(null)
      }
    },
    [failureText]
  )

  return {
    run,
    pending: current !== null,
    /** The `key` of the running action. */
    pendingKey: current?.key,
    /** The last failure, unless `failed` showed it. */
    failure,
    clearFailure: useCallback(() => setFailure(null), [])
  }
}

'use client'

import { useEffect, useState } from 'react'
import { useSeen } from '@/shared/model/seen-pages'
import type { PageRead, Streamed } from '@/shared/model/streamed'

type Answer<T> = { value: T } | { error: unknown }

/**
 * Follows a read of the page. Until it answers, `data` is what is known already, else what the read before it
 * answered, else undefined, which is the only time for a placeholder. `current` says that `data` is the answer of
 * this read. Without a source the page is still loading.
 */
export const useStreamed = <T>(
  source: Streamed<T> | undefined,
  known?: T
): {
  data: T | undefined
  current: boolean
  /** The data is only what was known already. Show it, and let nobody change anything by it. */
  outdated: boolean
} => {
  const [settled, setSettled] = useState<{ source: Streamed<T>; answer: Answer<T> }>()
  const [last, setLast] = useState<{ value: T }>()

  useEffect(() => {
    if (!source || !('pending' in source)) return
    let wanted = true
    const settle = (answer: Answer<T>) => {
      if (wanted) setSettled({ source, answer })
    }
    source.pending.then(
      value => settle({ value }),
      (error: unknown) => settle({ error })
    )
    return () => {
      wanted = false
    }
  }, [source])

  const late = source && settled?.source === source ? settled.answer : undefined
  const answer = source && !('pending' in source) ? source : late
  if (!answer) return { data: known ?? last?.value, current: false, outdated: !last && known !== undefined }
  // For the error page of the route, like a read that failed before the page started.
  if ('error' in answer) throw answer.error
  if (!last || !Object.is(last.value, answer.value)) setLast({ value: answer.value })
  return { data: answer.value, current: true, outdated: false }
}

/**
 * Follows the main read of a page and remembers its answer, so that the page has it at once when somebody comes back.
 * `name` and `address` say which page it is, with everything that decides what the read answers. Never for what may
 * hold a secret, such as the output of inspect.
 */
export const useStreamedPage = <T>(source: Streamed<PageRead<T>> | undefined, name: string, address: string) => {
  const { seen, remember, forget } = useSeen<T>(name, address)
  const known: PageRead<T> | undefined = seen === undefined ? undefined : { ok: true, data: seen }
  const { data: read, current } = useStreamed(source, known)
  const answer = current ? read : undefined
  // What this page read itself stays in use while it reads again. What an earlier visit left has to be confirmed first.
  const [confirmed, setConfirmed] = useState<string>()
  if (current && confirmed !== address) setConfirmed(address)

  useEffect(() => {
    if (answer?.ok) remember(answer.data)
    else if (answer) forget()
    // The two functions belong to the address, so what one address answered is never kept for another.
  }, [answer, remember, forget])

  return {
    data: read?.ok ? read.data : undefined,
    current,
    /** The data is from an earlier visit. Show it, and let nobody change anything by it. */
    outdated: !current && seen !== undefined && confirmed !== address,
    failure: read && !read.ok ? read.failure : undefined
  }
}

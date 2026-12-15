import { useCallback, useEffect, useRef, useState } from 'react'

/** Follow appended output until the reader deliberately scrolls away. */
export const useFollowOutput = <T extends HTMLElement>(content: unknown, enabled = true) => {
  const outputRef = useRef<T | null>(null)
  const shouldFollow = useRef(true)
  const wasEnabled = useRef(enabled)
  // Unknown until the output is first scrolled, by the reader or to the end.
  const lastScrollTop = useRef<number | null>(null)
  const [isAtBottom, setIsAtBottom] = useState(true)

  // Only scrolling towards the top leaves the tail. Content that grows or is measured late can move the
  // scroll position without the reader doing anything.
  const onScroll = useCallback(() => {
    const output = outputRef.current
    const atBottom = !output || output.scrollHeight - output.scrollTop - output.clientHeight <= 80
    if (atBottom) shouldFollow.current = true
    else if (lastScrollTop.current === null || output.scrollTop < lastScrollTop.current) shouldFollow.current = false
    lastScrollTop.current = output?.scrollTop ?? null
    setIsAtBottom(atBottom)
  }, [])

  const scrollToLatest = useCallback(() => {
    const output = outputRef.current
    if (output) {
      if (typeof output.scrollTo === 'function') output.scrollTo({ top: output.scrollHeight, behavior: 'instant' })
      else output.scrollTop = output.scrollHeight
      lastScrollTop.current = output.scrollTop
    }
    shouldFollow.current = true
    setIsAtBottom(true)
  }, [])

  /** Scroll to the end again if the reader is still following, such as after lines were measured. */
  const keepFollowing = useCallback(() => {
    if (wasEnabled.current && shouldFollow.current) scrollToLatest()
  }, [scrollToLatest])

  useEffect(() => {
    if (enabled && !wasEnabled.current) shouldFollow.current = true
    wasEnabled.current = enabled
    if (enabled && shouldFollow.current) scrollToLatest()
  }, [content, enabled, scrollToLatest])

  return { outputRef, onScroll, isAtBottom, scrollToLatest, keepFollowing }
}

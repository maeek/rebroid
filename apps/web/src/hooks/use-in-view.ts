'use client'

import { useEffect, useState, type RefObject } from 'react'

/** Whether the element is near the viewport; work such as screen captures pauses while it is scrolled away. */
export function useInView(node: RefObject<Element | null>, enabled = true, rootMargin = '200px') {
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const element = node.current
    if (!enabled || !element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin })
    observer.observe(element)
    return () => observer.disconnect()
  }, [node, enabled, rootMargin])
  return enabled && inView
}

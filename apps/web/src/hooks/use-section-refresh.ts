'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

/**
 * For a frame that keeps its data while its sections change: shows the next section at once with what the page has,
 * and reads the page again behind it, so that the section is no older than one that waited for the server.
 */
export const useSectionRefresh = (section: string) => {
  const router = useRouter()
  const shown = useRef(section)
  useEffect(() => {
    if (shown.current === section) return
    shown.current = section
    router.refresh()
  }, [router, section])
}

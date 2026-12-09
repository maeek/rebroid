'use client'

import { useEffect } from 'react'
import { useTheme } from 'next-themes'

/** Keeps the browser chrome and status bar on the page background when the theme is chosen in the app, not the OS. */
export function ThemeColorMeta() {
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    if (!resolvedTheme) return
    const color = getComputedStyle(document.body).backgroundColor
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = color
    }
  }, [resolvedTheme])

  return null
}

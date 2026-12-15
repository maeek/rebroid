'use client'

import { useSyncExternalStore } from 'react'

const queryMedia = (query: string) => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : undefined)

/**
 * Tracks a CSS media query. `serverValue` is returned during server rendering and hydration,
 * so callers can tell "not known yet" (null) from "does not match" (false).
 */
export const useMediaQuery = <T extends boolean | null>(query: string, serverValue: T) =>
  useSyncExternalStore<boolean | T>(
    onChange => {
      const media = queryMedia(query)
      media?.addEventListener('change', onChange)
      return () => media?.removeEventListener('change', onChange)
    },
    () => queryMedia(query)?.matches ?? false,
    () => serverValue
  )

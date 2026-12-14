'use client'

import { useEffect, useSyncExternalStore } from 'react'

let faviconOverride: string | null = null
const listeners = new Set<() => void>()

const setFaviconOverride = (href: string | null) => {
  if (faviconOverride === href) return
  faviconOverride = href
  for (const listener of listeners) listener()
}

const subscribe = (onChange: () => void) => {
  listeners.add(onChange)
  return () => listeners.delete(onChange)
}

/** The tab icon a page asked for in place of the Rebroid icon, if any. */
export const useFaviconOverride = () =>
  useSyncExternalStore(
    subscribe,
    () => faviconOverride,
    () => null
  )

/** Shows a page's own title and icon in the browser tab while it is mounted. */
export const useDocumentIdentity = ({ title, icon }: { title: string; icon?: string | null }) => {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => {
      // Leave a title that a newer route already set.
      if (document.title === title) document.title = previous
    }
  }, [title])

  useEffect(() => {
    if (!icon) return
    setFaviconOverride(icon)
    return () => {
      if (faviconOverride === icon) setFaviconOverride(null)
    }
  }, [icon])
}

/** Server pages render this to name the browser tab after what they show. */
export const DocumentIdentity = (props: { title: string; icon?: string | null }) => {
  useDocumentIdentity(props)
  return null
}

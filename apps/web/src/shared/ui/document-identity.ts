'use client'

import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import { documentTitle } from '@/shared/model/document-title'
import { resolveAppIconUrl } from '@/shared/model/media/image-url'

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

/**
 * Keeps the tab named after an open app while mounted. The page's metadata gives it the page's own name, also after
 * a client navigation, so this re-applies the app's name whenever the head changes. The next page names itself, so the
 * observer has to be gone in the commit that brings that page's title.
 */
export const useDocumentTitle = (name: string) => {
  const title = documentTitle(name)
  useLayoutEffect(() => {
    const apply = () => {
      if (document.title !== title) document.title = title
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [title])
}

/** Shows the given icon address in the tab while mounted. */
export const useDocumentFaviconHref = (href: string | null) => {
  useEffect(() => {
    if (!href) return
    setFaviconOverride(href)
    return () => {
      if (faviconOverride === href) setFaviconOverride(null)
    }
  }, [href])
}

/** Shows an open app's name and icon in the browser tab while mounted. */
export const DocumentIdentity = ({ title, icon }: { title: string; icon: string | null }) => {
  useDocumentTitle(title)
  useDocumentFaviconHref(icon ? resolveAppIconUrl(icon) : null)
  return null
}

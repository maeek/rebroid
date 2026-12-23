'use client'

import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import { documentTitle } from '@/shared/model/document-title'
import { resolveAppIconUrl } from '@/shared/model/media/image-url'
import type { MarkSubject } from './branding/mark-subject'

/** A value the open page puts in place of the console's own, for as long as it is mounted. */
const pageOverride = <T>() => {
  let current: T | null = null
  const listeners = new Set<() => void>()
  const set = (value: T | null) => {
    if (current === value) return
    current = value
    for (const listener of listeners) listener()
  }
  const subscribe = (onChange: () => void) => {
    listeners.add(onChange)
    return () => listeners.delete(onChange)
  }
  return {
    useValue: () =>
      useSyncExternalStore(
        subscribe,
        () => current,
        () => null
      ),
    useOverride: (value: T | null) => {
      useEffect(() => {
        if (value === null) return
        set(value)
        return () => {
          if (current === value) set(null)
        }
      }, [value])
    }
  }
}

const favicon = pageOverride<string>()
const markSubject = pageOverride<MarkSubject>()

/** The tab icon a page asked for in place of the Rebroid icon, if any. */
export const useFaviconOverride = favicon.useValue

/** Shows the given icon address in the tab while mounted. */
export const useDocumentFaviconHref = favicon.useOverride

/** What the Rebroid mark shows in place of its tiles, if anything. */
export const useMarkSubject = markSubject.useValue

/** Turns the Rebroid mark into the kind of machine this page is about while mounted. */
export const useMarkIdentity = markSubject.useOverride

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

/** Shows an open app's name and icon in the browser tab, and Android in the Rebroid mark, while mounted. */
export const DocumentIdentity = ({ title, icon }: { title: string; icon: string | null }) => {
  useDocumentTitle(title)
  useDocumentFaviconHref(icon ? resolveAppIconUrl(icon) : null)
  useMarkIdentity('android')
  return null
}

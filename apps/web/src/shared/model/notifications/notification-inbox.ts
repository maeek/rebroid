'use client'

import { useSyncExternalStore } from 'react'
import type { Route } from 'next'

export type NotificationTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export type InboxNotification = {
  id: string
  title: string
  description?: string
  tone: NotificationTone
  createdAt: number
  read: boolean
  /** The page that shows more about it. */
  href?: Route
  /** The page that was open when it came. */
  page?: string
  /** What the server's logs call the failed request. */
  requestId?: string
  errorCode?: string
}

const notificationInboxLimit = 50

const storageKey = 'rebroid-notification-inbox'

type InboxState = { items: readonly InboxNotification[] }

const emptyState: InboxState = { items: [] }
let state: InboxState = emptyState
let hydrated = false
const listeners = new Set<() => void>()

const isOptionalText = (value: unknown) => value === undefined || typeof value === 'string'

const isInboxNotification = (value: unknown): value is InboxNotification => {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    isOptionalText(item.description) &&
    typeof item.tone === 'string' &&
    typeof item.createdAt === 'number' &&
    typeof item.read === 'boolean' &&
    [item.href, item.page, item.requestId, item.errorCode].every(isOptionalText)
  )
}

const hydrate = () => {
  if (hydrated || typeof window === 'undefined') return
  hydrated = true
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? '[]')
    if (Array.isArray(stored)) state = { items: stored.filter(isInboxNotification).slice(0, notificationInboxLimit) }
  } catch {
    state = emptyState
  }
}

const commit = (items: readonly InboxNotification[]) => {
  state = { items }
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(items))
  } catch {
    // Storage can be full or disabled; the in-memory inbox still works for this page.
  }
  listeners.forEach(listener => listener())
}

const subscribe = (listener: () => void) => {
  hydrate()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => {
  hydrate()
  return state
}

const getServerSnapshot = () => emptyState

export const recordNotification = ({
  title,
  description,
  tone,
  href,
  createdAt,
  requestId,
  errorCode
}: {
  title: string
  description?: string
  tone: NotificationTone
  href?: Route
  /** When it happened, for something that is told later. Now when left out. */
  createdAt?: number
  requestId?: string
  errorCode?: string
}) => {
  hydrate()
  const about = {
    // Something from before says nothing about the page that is open now.
    ...(createdAt === undefined && { page: window.location.pathname }),
    ...(requestId && { requestId }),
    ...(errorCode && { errorCode })
  }
  const [latest] = state.items
  // Repeated notices, such as a polling failure, refresh the newest entry instead of filling the inbox.
  if (
    createdAt === undefined &&
    latest &&
    latest.title === title &&
    latest.description === description &&
    latest.tone === tone
  ) {
    commit([{ ...latest, ...about, createdAt: Date.now(), read: false }, ...state.items.slice(1)])
    return
  }
  const item: InboxNotification = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    description,
    tone,
    createdAt: createdAt ?? Date.now(),
    read: false,
    ...(href && { href }),
    ...about
  }
  const items = [item, ...state.items].sort((left, right) => right.createdAt - left.createdAt)
  commit(items.slice(0, notificationInboxLimit))
}

export const markNotificationsRead = () => {
  hydrate()
  if (state.items.every(item => item.read)) return
  commit(state.items.map(item => (item.read ? item : { ...item, read: true })))
}

export const clearNotifications = () => {
  hydrate()
  if (state.items.length > 0) commit([])
}

export const useNotificationInbox = () => {
  const { items } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return { items, unread: items.filter(item => !item.read).length }
}

/** Test-only reset of the module-level inbox. */
export const resetNotificationInbox = () => {
  state = emptyState
  hydrated = false
}

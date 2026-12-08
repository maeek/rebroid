'use client'

import { useSyncExternalStore } from 'react'

export type NotificationTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export type InboxNotification = {
  id: string
  title: string
  description?: string
  tone: NotificationTone
  createdAt: number
  read: boolean
}

export const notificationInboxLimit = 50

const storageKey = 'rebroid-notification-inbox'

type InboxState = { items: readonly InboxNotification[] }

const emptyState: InboxState = { items: [] }
let state: InboxState = emptyState
let hydrated = false
const listeners = new Set<() => void>()

const isInboxNotification = (value: unknown): value is InboxNotification => {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Record<string, unknown>
  return (
    typeof item.id === 'string' &&
    typeof item.title === 'string' &&
    (item.description === undefined || typeof item.description === 'string') &&
    typeof item.tone === 'string' &&
    typeof item.createdAt === 'number' &&
    typeof item.read === 'boolean'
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
  tone
}: {
  title: string
  description?: string
  tone: NotificationTone
}) => {
  hydrate()
  const [latest] = state.items
  // Repeated notices, such as a polling failure, refresh the newest entry instead of filling the inbox.
  if (latest && latest.title === title && latest.description === description && latest.tone === tone) {
    commit([{ ...latest, createdAt: Date.now(), read: false }, ...state.items.slice(1)])
    return
  }
  const item: InboxNotification = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    description,
    tone,
    createdAt: Date.now(),
    read: false
  }
  commit([item, ...state.items].slice(0, notificationInboxLimit))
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

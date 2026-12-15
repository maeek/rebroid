'use client'

import { useSyncExternalStore } from 'react'

/** Chromium's install prompt event. Firefox and Safari never fire it, so nothing offers installation there. */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export const pwaInstallDismissedKey = 'rebroid:pwa-install-dismissed'

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installed = false
let listening = false
const subscribers = new Set<() => void>()

const notify = () => subscribers.forEach(subscriber => subscriber())

const isBeforeInstallPromptEvent = (event: Event): event is BeforeInstallPromptEvent =>
  'prompt' in event && typeof event.prompt === 'function'

const runsStandalone = () =>
  (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

const readDismissed = () => {
  try {
    return window.localStorage.getItem(pwaInstallDismissedKey) === '1'
  } catch {
    return false
  }
}

/**
 * Holds back the browser's own install banner and keeps its prompt for the shell's quieter install item. Call it
 * as early as possible: the event can fire before the shell mounts.
 */
export const listenForPwaInstallPrompt = () => {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    if (!isBeforeInstallPromptEvent(event)) return
    deferredPrompt = event
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installed = true
    notify()
  })
}

const subscribe = (subscriber: () => void) => {
  listenForPwaInstallPrompt()
  subscribers.add(subscriber)
  window.addEventListener('storage', subscriber)
  return () => {
    subscribers.delete(subscriber)
    window.removeEventListener('storage', subscriber)
  }
}

const canOfferInstall = () => Boolean(deferredPrompt) && !installed && !runsStandalone() && !readDismissed()

const installApp = async () => {
  const prompt = deferredPrompt
  if (!prompt) return
  // A prompt can be shown once; the browser fires a fresh event if installation stays possible.
  deferredPrompt = null
  notify()
  await prompt.prompt()
  const { outcome } = await prompt.userChoice
  if (outcome === 'accepted') installed = true
  notify()
}

const dismissInstall = () => {
  try {
    window.localStorage.setItem(pwaInstallDismissedKey, '1')
  } catch {
    // Without storage the offer still hides until the next visit.
    deferredPrompt = null
  }
  notify()
}

/** Whether the shell may offer installing Rebroid as an app, and the actions for that offer. */
export const usePwaInstall = () => {
  const available = useSyncExternalStore(subscribe, canOfferInstall, () => false)
  return { available, install: installApp, dismiss: dismissInstall }
}

/** Test seam: forgets the captured prompt and listeners. */
export const resetPwaInstallPromptForTests = () => {
  deferredPrompt = null
  installed = false
  listening = false
  subscribers.clear()
}

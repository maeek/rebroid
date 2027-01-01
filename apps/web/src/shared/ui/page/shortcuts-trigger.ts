'use client'

import { createContext, type RefObject } from 'react'

/** The Shortcuts tab of the mobile navigation. The menu behind More opens it while a page has its own tools there. */
export const ShortcutsTrigger = createContext<RefObject<HTMLButtonElement | null> | null>(null)

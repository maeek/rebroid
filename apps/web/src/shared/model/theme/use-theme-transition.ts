'use client'

import { useCallback, useEffect } from 'react'
import { useTheme } from 'next-themes'
import { flushSync } from 'react-dom'

type Point = { x: number; y: number }

const pointerOriginMaxAgeMs = 1000
const themeTransitionAttribute = 'data-theme-transition'

let lastPointer: (Point & { time: number }) | undefined
let listeningForPointer = false

const rememberPointer = (event: PointerEvent) => {
  lastPointer = { x: event.clientX, y: event.clientY, time: performance.now() }
}

const listenForPointer = () => {
  if (listeningForPointer) return
  listeningForPointer = true
  window.addEventListener('pointerdown', rememberPointer, { capture: true, passive: true })
}

// The reveal starts under the pointer that picked the theme, or at the focused control for keyboard picks.
const revealOrigin = (): Point => {
  if (lastPointer && performance.now() - lastPointer.time < pointerOriginMaxAgeMs) {
    return { x: lastPointer.x, y: lastPointer.y }
  }

  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body) {
    const rect = active.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }
  }

  return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
}

const canAnimateThemeChange = () =>
  typeof document.startViewTransition === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Returns a theme setter that reveals the new theme in a circle growing from the picking control.
 * Falls back to an instant change without View Transitions support or with reduced motion.
 */
export const useThemeTransition = () => {
  const { setTheme, resolvedTheme, systemTheme } = useTheme()

  useEffect(listenForPointer, [])

  return useCallback(
    (nextTheme: string) => {
      const nextResolvedTheme = nextTheme === 'system' ? systemTheme : nextTheme
      if (nextResolvedTheme === resolvedTheme || !canAnimateThemeChange()) {
        setTheme(nextTheme)
        return
      }

      const { x, y } = revealOrigin()
      const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
      const root = document.documentElement
      // The reveal keyframes in globals.css read these.
      root.style.setProperty('--theme-reveal-x', `${x}px`)
      root.style.setProperty('--theme-reveal-y', `${y}px`)
      root.style.setProperty('--theme-reveal-radius', `${radius}px`)
      root.setAttribute(themeTransitionAttribute, '')

      // next-themes applies the class in an effect; flushSync commits it before the new snapshot is taken.
      const transition = document.startViewTransition(() => {
        flushSync(() => setTheme(nextTheme))
      })

      // A skipped transition (hidden tab, another transition) rejects ready; the theme still changes.
      transition.ready.catch(() => undefined)
      transition.finished
        .catch(() => undefined)
        .finally(() => {
          root.removeAttribute(themeTransitionAttribute)
          root.style.removeProperty('--theme-reveal-x')
          root.style.removeProperty('--theme-reveal-y')
          root.style.removeProperty('--theme-reveal-radius')
        })
    },
    [resolvedTheme, setTheme, systemTheme]
  )
}

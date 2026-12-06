'use client'

import { useContext, useLayoutEffect, useRef } from 'react'
import { ResourceNavigationMotionContext, type ResourceSelection } from './resource-navigation-motion-scope'

const glideDuration = 180

const indicatorBounds = (item: HTMLElement) => ({
  transform: `translate(${item.offsetLeft}px, ${item.offsetTop}px)`,
  width: `${item.offsetWidth}px`,
  height: `${item.offsetHeight}px`
})

const matchesBounds = (style: CSSStyleDeclaration, bounds: ReturnType<typeof indicatorBounds>) =>
  style.transform === bounds.transform && style.width === bounds.width && style.height === bounds.height

export const useResourceNavigationIndicator = <T extends HTMLElement>(
  currentId: string | undefined,
  scope: string,
  enabled = true,
  preserveScroll = false
) => {
  const containerRef = useRef<T>(null)
  const indicatorRef = useRef<HTMLSpanElement>(null)
  const localSelection = useRef<ResourceSelection | undefined>(undefined)
  const animation = useRef<Animation | null>(null)
  const history = useContext(ResourceNavigationMotionContext)

  useLayoutEffect(() => {
    const container = containerRef.current
    const indicator = indicatorRef.current
    if (!enabled || !indicator || !window.matchMedia) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const cancel = () => animation.current?.cancel()
    preference.addEventListener('change', cancel)
    return () => {
      preference.removeEventListener('change', cancel)
      const glide = animation.current
      const selection = localSelection.current
      if (preserveScroll && selection && container) selection.scrollLeft = container.scrollLeft
      // The next template gets a new DOM node. Hand it the visible position before this one disappears.
      if (glide?.playState === 'running' && selection && !preference.matches) {
        const { transform, width, height } = getComputedStyle(indicator)
        selection.interrupted = {
          bounds: { transform, width, height },
          startedAt: performance.now() - Number(glide.currentTime ?? 0)
        }
      }
      cancel()
      animation.current = null
    }
  }, [enabled, preserveScroll])

  useLayoutEffect(() => {
    const container = containerRef.current
    const indicator = indicatorRef.current
    if (!enabled || !container || !indicator) return
    const items = Array.from(container.querySelectorAll<HTMLElement>('[data-resource-item]'))
    const current = items.find(item => item.dataset.resourceItem === currentId)
    if (!current) {
      animation.current?.cancel()
      delete container.dataset.indicatorReady
      return
    }

    const selection = history?.current.get(scope) ?? localSelection.current
    if (preserveScroll && !localSelection.current && selection?.scrollLeft !== undefined) {
      container.scrollLeft = selection.scrollLeft
    }
    const previous = items.find(item => item.dataset.resourceItem === selection?.id)
    const target = indicatorBounds(current)
    const changed = selection?.id !== currentId
    const interrupted = selection?.interrupted
    container.dataset.indicatorReady = 'true'
    if (changed || interrupted || !matchesBounds(indicator.style, target)) {
      let origin = previous ? indicatorBounds(previous) : target
      const elapsed = interrupted ? performance.now() - interrupted.startedAt : glideDuration
      const resuming = !changed && !!interrupted && elapsed < glideDuration
      if (resuming) origin = selection.origin
      else if (interrupted && elapsed < glideDuration) origin = interrupted.bounds
      if (animation.current?.playState === 'running') {
        const { transform, width, height } = getComputedStyle(indicator)
        origin = { transform, width, height }
      }
      animation.current?.cancel()
      Object.assign(indicator.style, target)
      if (
        previous &&
        (changed || resuming) &&
        window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        indicator.animate
      ) {
        animation.current = indicator.animate([origin, target], {
          duration: glideDuration,
          easing: 'cubic-bezier(0.2, 0, 0, 1)'
        })
        if (resuming) animation.current.currentTime = elapsed
      }
      if (currentId) {
        const next = { id: currentId, origin }
        localSelection.current = next
        history?.current.set(scope, next)
      }
    }

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const position = indicatorBounds(current)
      if (matchesBounds(indicator.style, position)) return
      animation.current?.cancel()
      Object.assign(indicator.style, position)
    })
    observer.observe(container)
    items.forEach(item => observer.observe(item))
    return () => observer.disconnect()
  })

  return { containerRef, indicatorRef }
}

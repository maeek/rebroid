'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import motion from './resource-navigation-motion.module.css'
import {
  resourceNavigationActiveClassName,
  resourceNavigationItemClassName,
  resourceNavigationInteractiveClassName,
  resourceNavigationListClassName
} from './resource-navigation-style'
import { useResourceNavigationIndicator } from './use-resource-navigation-indicator'
import type { Route } from 'next'

type ResourceNavigationItem = {
  id: string
  label: string
  icon?: ReactNode
  href?: Route
  current?: boolean
}

export const ResourceNavigation = ({
  label,
  items,
  leadingAction,
  preserveScroll = false
}: {
  label: string
  leadingAction?: ReactNode
  items: ResourceNavigationItem[]
  preserveScroll?: boolean
}) => {
  const selected = useRef<HTMLAnchorElement>(null)
  const currentId = items.find(item => item.current)?.id
  const { containerRef, indicatorRef } = useResourceNavigationIndicator<HTMLElement>(
    currentId,
    label,
    true,
    preserveScroll
  )
  useLayoutEffect(() => {
    const item = selected.current
    if (!preserveScroll) {
      item?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      return
    }

    const navigation = item?.parentElement
    if (!item || !navigation || navigation.scrollWidth <= navigation.clientWidth) return

    const itemBounds = item.getBoundingClientRect()
    const navigationBounds = navigation.getBoundingClientRect()
    if (itemBounds.left < navigationBounds.left) navigation.scrollLeft += itemBounds.left - navigationBounds.left
    if (itemBounds.right > navigationBounds.right) navigation.scrollLeft += itemBounds.right - navigationBounds.right
  }, [currentId, preserveScroll])

  return (
    <nav
      ref={containerRef}
      aria-label={label}
      className={cn(resourceNavigationListClassName, leadingAction && 'max-lg:items-center')}
    >
      {leadingAction}
      {items.map(item => {
        const className = cn(
          resourceNavigationItemClassName,
          'inline-flex items-center gap-1.5',
          item.current && resourceNavigationActiveClassName
        )
        const content = (
          <>
            {item.icon && (
              <span
                aria-hidden='true'
                className='shrink-0'
              >
                {item.icon}
              </span>
            )}
            {item.label}
          </>
        )

        return item.href ? (
          <Link
            key={item.id}
            data-resource-item={item.id}
            href={item.href}
            scroll={!preserveScroll}
            aria-current={item.current ? 'page' : undefined}
            ref={item.current ? selected : undefined}
            className={cn(className, resourceNavigationInteractiveClassName)}
          >
            {content}
          </Link>
        ) : (
          <span
            key={item.id}
            data-resource-item={item.id}
            aria-current={item.current ? 'page' : undefined}
            className={className}
          >
            {content}
          </span>
        )
      })}
      <span
        ref={indicatorRef}
        aria-hidden
        className={motion.indicator}
        data-slot='resource-navigation-indicator'
      />
    </nav>
  )
}

'use client'

import * as React from 'react'
import { Popover as PopoverPrimitive } from '@base-ui/react/popover'
import { getBaseChildren, getBaseRender } from '@/components/ui/base-render'
import { popupFadeClassName } from '@/components/ui/feedback-motion'
import { usePortalContainer } from '@/components/ui/portal-container'
import { floatingLayerClassName, menuSurfaceClassName, triggerResetClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

const Popover = PopoverPrimitive.Root

const PopoverTrigger = ({
  asChild,
  children,
  className,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger> & {
  asChild?: boolean
}) => {
  const view = getBaseRender(asChild, children)

  return (
    <PopoverPrimitive.Trigger
      render={view}
      className={cn(!asChild && triggerResetClassName, className)}
      {...props}
    >
      {getBaseChildren(asChild, children)}
    </PopoverPrimitive.Trigger>
  )
}

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Popup>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Popup> & {
    align?: 'start' | 'center' | 'end'
    collisionAvoidance?: React.ComponentProps<typeof PopoverPrimitive.Positioner>['collisionAvoidance']
    collisionPadding?: number
    side?: 'top' | 'right' | 'bottom' | 'left'
    sideOffset?: number
  }
>(
  (
    { className, align = 'center', collisionAvoidance, collisionPadding, side = 'bottom', sideOffset = 4, ...props },
    ref
  ) => (
    <PopoverPrimitive.Portal container={usePortalContainer()}>
      <PopoverPrimitive.Positioner
        align={align}
        className={floatingLayerClassName}
        collisionAvoidance={collisionAvoidance}
        collisionPadding={collisionPadding}
        side={side}
        sideOffset={sideOffset}
      >
        <PopoverPrimitive.Popup
          ref={ref}
          className={cn('z-50 w-72 p-4 outline-none', popupFadeClassName, menuSurfaceClassName, className)}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
)
PopoverContent.displayName = 'PopoverContent'

export { Popover, PopoverTrigger, PopoverContent }

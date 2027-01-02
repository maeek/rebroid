'use client'

import * as React from 'react'
import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { IconCheck, IconMinus } from '@tabler/icons-react'
import { filledFocusRingClassName, markSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/**
 * The fill is a layer of its own, above the circle and below the mark: a dot that grows past the edge and settles on it.
 * It is a transition, so a checkbox that is checked from the start stands still.
 */
const fillClassName = cn(
  'isolate before:absolute before:-inset-px before:-z-10 before:scale-0 before:rounded-full before:bg-primary before:content-[""]',
  'before:transition-[scale] before:duration-120 before:ease-out motion-reduce:before:transition-none',
  'data-[checked]:before:scale-100 data-[checked]:before:duration-260 data-[checked]:before:ease-overshoot'
)

/** The mark follows the fill, so it never shows on the empty circle. */
const markClassName = cn(
  'flex items-center justify-center text-current transition-[scale,opacity] delay-60 duration-200 ease-overshoot motion-reduce:transition-none',
  'data-[starting-style]:scale-50 data-[starting-style]:opacity-0',
  'data-[ending-style]:scale-50 data-[ending-style]:opacity-0 data-[ending-style]:delay-0 data-[ending-style]:duration-75 data-[ending-style]:ease-out'
)

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, indeterminate, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    indeterminate={indeterminate}
    className={cn(
      // The circle stays 16px; an invisible hit area reaches 24px, and 44px on touch screens.
      // A list makes the circle larger on touch, so the mark is centered in whatever size it has.
      'peer relative grid place-content-center size-4 shrink-0 rounded-full after:absolute after:-inset-1 after:content-[""] touch:after:-inset-3.5 transition-[background-color,border-color,color,box-shadow] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
      markSurfaceClassName,
      filledFocusRingClassName,
      fillClassName,
      'data-[checked]:!border-primary data-[checked]:!text-primary-foreground',
      'data-[indeterminate]:border-primary data-[indeterminate]:text-primary',
      className
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className={markClassName}>
      {indeterminate ? (
        <IconMinus
          aria-hidden
          stroke={3}
          className='size-3'
        />
      ) : (
        <IconCheck
          aria-hidden
          stroke={3}
          className='size-3'
        />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }

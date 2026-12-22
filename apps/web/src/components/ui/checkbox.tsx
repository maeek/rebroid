'use client'

import * as React from 'react'
import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { IconCheck, IconMinus } from '@tabler/icons-react'
import { controlHoverClassName, controlSurfaceClassName, filledFocusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, indeterminate, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    indeterminate={indeterminate}
    className={cn(
      // The box stays 16px; an invisible hit area reaches 24px, and 44px on touch screens.
      'peer relative size-4 shrink-0 rounded-[0.4rem] after:absolute after:-inset-1 after:content-[""] touch:after:-inset-3.5 transition-[background-color,border-color,color,box-shadow] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
      controlSurfaceClassName,
      controlHoverClassName,
      filledFocusRingClassName,
      'data-[checked]:!border-primary data-[checked]:!bg-primary data-[checked]:!text-primary-foreground',
      'data-[indeterminate]:border-primary data-[indeterminate]:text-primary',
      className
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className={cn('flex items-center justify-center text-current')}>
      {indeterminate ? (
        <IconMinus
          aria-hidden
          className='size-4'
        />
      ) : (
        <IconCheck
          aria-hidden
          className='size-4'
        />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }

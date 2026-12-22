'use client'

import * as React from 'react'
import { Switch as SwitchPrimitives } from '@base-ui/react/switch'
import { controlHoverClassName, controlSurfaceClassName, filledFocusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      // 24px tall to the eye; an invisible hit area reaches 44px on touch screens.
      'peer relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 after:absolute after:content-[""] touch:after:-inset-x-1 touch:after:-inset-y-3 transition-[background-color,border-color] duration-150 ease-out motion-reduce:transition-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
      controlSurfaceClassName,
      controlHoverClassName,
      filledFocusRingClassName,
      'data-[checked]:!border-primary data-[checked]:!bg-primary data-[checked]:hover:!bg-primary/90',
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb className='pointer-events-none block size-4.5 rounded-full bg-control-edge transition-[translate,background-color] duration-180 ease-out-strong motion-reduce:transition-none data-[checked]:translate-x-4 data-[checked]:bg-primary-foreground' />
  </SwitchPrimitives.Root>
))
Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }

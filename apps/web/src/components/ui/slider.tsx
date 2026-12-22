'use client'

import * as React from 'react'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { trackClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

type SliderProps = Omit<
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>,
  'defaultValue' | 'onValueChange' | 'onValueCommitted' | 'value'
> & {
  defaultValue?: number[]
  getAriaValueText?: React.ComponentPropsWithoutRef<typeof SliderPrimitive.Thumb>['getAriaValueText']
  onValueChange?: (value: number[]) => void
  onValueCommit?: (value: number[]) => void
  value?: number[]
}

const Slider = React.forwardRef<React.ElementRef<typeof SliderPrimitive.Root>, SliderProps>(
  ({ className, getAriaValueText, onValueChange, onValueCommit, 'aria-label': ariaLabel, ...props }, ref) => (
    <SliderPrimitive.Root
      ref={ref}
      className={cn(
        'relative flex w-full touch-none select-none items-center py-1.5 touch:py-0 data-[disabled]:opacity-50',
        className
      )}
      aria-label={ariaLabel}
      onValueChange={value => onValueChange?.(Array.isArray(value) ? [...value] : [value])}
      onValueCommitted={value => onValueCommit?.(Array.isArray(value) ? [...value] : [value])}
      {...props}
    >
      <SliderPrimitive.Control className='relative flex h-6 w-full touch-none select-none items-center touch:h-11'>
        <SliderPrimitive.Track className={cn('relative h-2 w-full grow overflow-hidden rounded-full', trackClassName)}>
          <SliderPrimitive.Indicator className='absolute h-full rounded-full bg-primary' />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          // The thumb wraps the range input that takes focus.
          className='block size-5 rounded-full border-2 border-primary bg-background shadow-control outline-offset-2 outline-ring transition-[scale] duration-150 ease-out hover:scale-110 active:scale-95 has-[:focus-visible]:outline-2 motion-reduce:transition-none'
          getAriaLabel={ariaLabel ? () => ariaLabel : undefined}
          getAriaValueText={getAriaValueText}
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
)
Slider.displayName = 'Slider'

export { Slider }

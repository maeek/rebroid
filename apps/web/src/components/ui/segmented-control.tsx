'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { filledFocusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export type SegmentedControlOption<Value extends string> = {
  value: Value
  label: ReactNode
  disabled?: boolean
}

const placeHighlight = (group: HTMLElement, highlight: HTMLElement, animate: boolean) => {
  const selected = group.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
  // Nothing is selected, or the control is not laid out yet. The option then draws its own fill.
  if (!selected?.offsetWidth) {
    delete group.dataset.highlight
    return
  }
  const still = !animate || group.dataset.highlight !== 'ready'
  if (still) highlight.style.transition = 'none'
  highlight.style.translate = `${selected.offsetLeft}px ${selected.offsetTop}px`
  highlight.style.width = `${selected.offsetWidth}px`
  highlight.style.height = `${selected.offsetHeight}px`
  if (!still) return
  // Settle at the new place before motion is allowed again.
  void highlight.offsetWidth
  highlight.style.transition = ''
  group.dataset.highlight = 'ready'
}

/** Slides one highlight between the options, also across rows when they wrap. */
const useSlidingHighlight = () => {
  const groupRef = useRef<HTMLDivElement>(null)
  const highlightRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (groupRef.current && highlightRef.current) placeHighlight(groupRef.current, highlightRef.current, true)
  })

  useLayoutEffect(() => {
    const group = groupRef.current
    const highlight = highlightRef.current
    if (!group || !highlight || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => placeHighlight(group, highlight, false))
    observer.observe(group)
    return () => observer.disconnect()
  }, [])

  return { groupRef, highlightRef }
}

/** Pill-shaped single choice for a few short, mutually exclusive options. */
export const SegmentedControl = <Value extends string>({
  value,
  options,
  onValueChange,
  disabled = false,
  size = 'md',
  className,
  id,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy
}: {
  value: Value
  options: readonly SegmentedControlOption<Value>[]
  onValueChange: (value: Value) => void
  disabled?: boolean
  /** `sm` matches the height of small buttons, for toolbars. */
  size?: 'md' | 'sm'
  className?: string
  id?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}) => {
  const { groupRef, highlightRef } = useSlidingHighlight()
  return (
    <RadioGroup
      ref={groupRef}
      id={id}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      value={value}
      disabled={disabled}
      onValueChange={(next: Value) => onValueChange(next)}
      className={cn(
        'group/segments relative isolate inline-flex max-w-full flex-wrap gap-0.5 rounded-[1.25rem] border border-control-border/70 bg-control p-0.5 data-[disabled]:opacity-50',
        className
      )}
    >
      <span
        ref={highlightRef}
        aria-hidden='true'
        className='pointer-events-none invisible absolute top-0 left-0 -z-10 rounded-full bg-primary transition-[translate,width,height] duration-200 ease-out-strong motion-reduce:transition-none group-data-[highlight=ready]/segments:visible'
      />
      {options.map(option => (
        <Radio.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className={cn(
            'inline-flex cursor-pointer items-center justify-center rounded-full font-medium whitespace-nowrap text-foreground-muted transition-colors duration-150 ease-out hover:text-foreground data-[checked]:bg-primary data-[checked]:text-primary-foreground group-data-[highlight=ready]/segments:data-[checked]:bg-transparent forced-colors:data-[checked]:underline data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
            size === 'sm'
              ? 'min-h-6.5 px-2.5 text-xs touch:min-h-9 touch:px-3'
              : 'min-h-8 px-3 text-sm touch:min-h-11 touch:px-4',
            filledFocusRingClassName
          )}
        >
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

/** Loading stand-in that takes the exact size the control will have, including when its options wrap. */
export const SegmentedControlPlaceholder = ({
  options,
  className
}: {
  options: readonly SegmentedControlOption<string>[]
  className?: string
}) => (
  <div
    aria-hidden='true'
    inert
    className={cn('relative inline-flex max-w-full', className)}
  >
    <SegmentedControl
      value=''
      options={options}
      onValueChange={() => {}}
      className={cn('invisible', className)}
    />
    <Skeleton className='absolute inset-0 rounded-[1.25rem]' />
  </div>
)
